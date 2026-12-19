"""Local, traceable scheduling rules confirmed by the owner on 2026-11-04.

Dates inferred here are scheduling references, never completed-service records.
"""
import hashlib
import json
import re
import unicodedata
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
from pathlib import Path
from ..errors import IntakeError
from .workbook import parse_date

RULE_VERSION = '2026-11-04.semantic-fields-and-titles.v5'
DATE_LABELS = {'actual_service': '原名单实际施工日期', 'explicit_due': '按原名单到期日反推',
               'list_date': '按原名单“日期”反推', 'report_date': '按当日名单日期反推',
               'overdue_offset': '按名单日期和逾期天数反推', 'membership_expiry': '原名单会员到期日'}
DATE_LABELS['combined_reference']='合写名单参考日（不代表各单项独立完工）'


def validated_cycle(value):
    try:
        n = Decimal(str(value))
        if not n.is_finite() or n != n.to_integral_value() or n <= 0:
            raise ValueError()
        return int(n)
    except (InvalidOperation, ValueError, TypeError):
        raise IntakeError('CYCLE_FORMAT_INVALID') from None


def catalog_at(root):
    return json.loads((Path(root) / 'knowledge/normalized/project_catalog.json').read_text(encoding='utf-8'))['items']


def resolve_project(raw, catalog):
    by_name = {}
    for p in catalog:
        for name in [p['name']] + p.get('aliases', []):
            by_name.setdefault(unicodedata.normalize('NFKC',name), {})[p['project_id']] = p
    text = unicodedata.normalize('NFKC',str(raw or '')).strip()
    if not text:
        raise IntakeError('PROJECT_MISSING')
    # Match the full name first: a catalog name can contain punctuation itself.
    parts = [text] if text in by_name else [x.strip() for x in re.split(r'[、＋+；;\n]+', text) if x.strip()]
    projects = {}
    for part in parts:
        choices = by_name.get(part, {})
        if len(choices) != 1:
            raise IntakeError('PROJECT_AMBIGUOUS_OR_UNMATCHED')
        p = next(iter(choices.values()))
        projects[p['project_id']] = p
    values = sorted(projects.values(), key=lambda p: p['project_id'])
    if not values:
        raise IntakeError('PROJECT_MISSING')
    periods = [p['followup_days'] for p in values]
    days = max(periods) if all(d is not None for d in periods) else None
    group_id = values[0]['project_id'] if len(values) == 1 else 'GROUP_' + hashlib.sha256(
        json.dumps([p['project_id'] for p in values]).encode()).hexdigest()[:24]
    return {'project_id': group_id, 'project_ids': [p['project_id'] for p in values],
            'project_names': [p['name'] for p in values], 'followup_days': days,
            'component_periods': periods, 'combined': len(values) > 1}


def project_resolution(payload, sheet, report_day, catalog):
    result = resolve_project(payload.get('project'), catalog)
    codes = []
    days = result['followup_days']
    if result['combined']:
        codes.append('COMBINED_COMMON_CYCLE' if len(set(result['component_periods'])) == 1 else 'COMBINED_LONGEST_CYCLE')
    service = None
    try:
        service = parse_date(payload.get('service_date'))
    except IntakeError:
        codes.append('SERVICE_DATE_INVALID')
    # Explicit source due dates take priority; their presence must not require
    # an invented service event or a guessed bundle completion.
    due_raw = payload.get('due_date')
    listed_raw = payload.get('unconfirmed_date')
    if due_raw not in (None, ''):
        due = parse_date(due_raw)
        basis = 'list_date' if sheet == '近3天将到期' and payload.get('_due_from_list_date') else 'explicit_due'
    elif listed_raw not in (None, ''):
        due = parse_date(listed_raw)
        basis = 'list_date'
    elif service:
        if days is None:
            raise IntakeError('FOLLOWUP_PERIOD_UNCONFIRMED')
        due = (date.fromisoformat(service) + timedelta(days=days)).isoformat()
        basis = 'actual_service'
    elif sheet == '今天该回访':
        due, basis = report_day, 'report_date'
    elif sheet == '近7天已逾期' and payload.get('overdue_days') not in (None, ''):
        offset = validated_cycle(payload['overdue_days'])
        if not 1 <= offset <= 7:
            raise IntakeError('TASK_WINDOW_MISMATCH')
        due = (date.fromisoformat(report_day) - timedelta(days=offset)).isoformat()
        basis = 'overdue_offset'
    else:
        raise IntakeError('SCHEDULE_DATE_MISSING')
    if service and service > report_day:
        if basis == 'actual_service':
            raise IntakeError('SERVICE_DATE_AFTER_REPORT')
        codes.append('SERVICE_DATE_AFTER_REPORT_SOURCE_DUE_USED')
    if 'SERVICE_DATE_INVALID' in codes and basis == 'actual_service':
        raise IntakeError('SERVICE_DATE_INVALID')
    reference = (date.fromisoformat(due) - timedelta(days=days)).isoformat() if days else None
    if basis != 'actual_service':
        codes.append('REFERENCE_DATE_INFERRED' if days else 'SOURCE_DUE_WITH_UNCONFIRMED_PERIOD')
        if service and reference != service:
            codes.append('SOURCE_DUE_OVERRIDES_CALCULATED_DATE')
    if payload.get('cycle_days') not in (None, ''):
        try:
            source_days = validated_cycle(payload['cycle_days'])
            if days is not None and source_days != days:
                if result['combined'] or basis != 'actual_service':
                    codes.append('SOURCE_CYCLE_DIFFERS_EFFECTIVE_CYCLE')
                else:
                    raise IntakeError('DSH_KNOWLEDGE_CYCLE_CONFLICT')
        except IntakeError as e:
            if e.code == 'CYCLE_FORMAT_INVALID' and basis != 'actual_service':
                codes.append('SOURCE_CYCLE_INVALID_DUE_USED')
            else:
                raise
    delta = (date.fromisoformat(due) - date.fromisoformat(report_day)).days
    if ((sheet == '今天该回访' and delta != 0) or
        (sheet == '近7天已逾期' and not -7 <= delta < 0) or
        (sheet == '近3天将到期' and not 1 <= delta <= 3)):
        if result['combined'] or basis != 'actual_service':
            codes.append('TASK_STAGE_RECLASSIFIED_FROM_DUE')
        else:
            raise IntakeError('TASK_WINDOW_MISMATCH')
    result.update(service_date=service, reference_date=reference, due_date=due,
                  task_type='项目周期回访' if delta==0 else '项目逾期回访' if delta<0 else '项目即将到期回访',
                  date_basis=basis, codes=sorted(set(codes)), rule_version=RULE_VERSION)
    return result


def ensure_resolution_schema(db):
    db.execute('''CREATE TABLE IF NOT EXISTS intake_resolutions(
        file_sha256 TEXT NOT NULL, sheet TEXT NOT NULL, row_number INTEGER NOT NULL,
        rule_version TEXT NOT NULL, resolution_json TEXT, task_key TEXT,
        PRIMARY KEY(file_sha256,sheet,row_number))''')
    db.execute('''CREATE TABLE IF NOT EXISTS rule_revalidations(
        file_sha256 TEXT NOT NULL, rule_version TEXT NOT NULL, at TEXT NOT NULL,
        summary_json TEXT NOT NULL, PRIMARY KEY(file_sha256,rule_version))''')
    db.execute('''CREATE TABLE IF NOT EXISTS intake_identity_changes(
        change_id INTEGER PRIMARY KEY AUTOINCREMENT,file_sha256 TEXT NOT NULL,sheet TEXT NOT NULL,
        row_number INTEGER NOT NULL,previous_customer_id TEXT,previous_vehicle_id TEXT,
        new_customer_id TEXT,new_vehicle_id TEXT,rule_version TEXT NOT NULL,at TEXT NOT NULL)''')
