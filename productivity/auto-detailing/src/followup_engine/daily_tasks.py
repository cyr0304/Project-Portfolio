import json
from datetime import date,timedelta
from pathlib import Path
from ..common import now
from ..errors import IntakeError
from ..ai_message.knowledge import Knowledge
from ..data_import.task_resolution import RULE_VERSION,ensure_resolution_schema,resolve_project

STAGE_BY_TYPE={'项目周期回访':'正常周期提醒','项目逾期回访':'已逾期提醒','项目即将到期回访':'提前到期提醒',
               '金卡即将到期提醒':'金卡即将到期','金卡已过期唤醒':'金卡已经过期',
               '会员卡即将到期提醒':'会员卡即将到期','会员卡已过期唤醒':'会员卡已经过期'}
CRITICAL_WARNINGS={'BEFORE_DATA_QUALITY_BASELINE'}


def select_daily_file(db,day,file_hash=None):
    date.fromisoformat(day)
    if file_hash:
        f=db.execute("SELECT * FROM files WHERE sha256=? AND report_date=? AND status='processed'",(file_hash,day)).fetchone()
        if not f:raise IntakeError('REPORT_HASH_NOT_VALID_FOR_DATE')
        return f
    files=db.execute("SELECT * FROM files WHERE report_date=? AND status='processed' ORDER BY received_at DESC,sha256",(day,)).fetchall()
    if not files:return None
    if len(files)>1 and files[0]['received_at']==files[1]['received_at']:
        raise IntakeError('LATEST_REPORT_VERSION_AMBIGUOUS_USE_FILE_HASH')
    return files[0]


def daily_snapshot(db,root,day,file_hash=None,register=True):
    ensure_resolution_schema(db)
    knowledge=Knowledge(root);source=select_daily_file(db,day,file_hash)
    if source is None:
        return {'day':day,'source':None,'tasks':[],'anomalies':[{'sheet':'','row_number':None,'payload':{},
                'codes':['TODAY_REPORT_NOT_RECEIVED'],'action':'未收到指定日期晨报；不把历史名单当成今日任务。'}],
                'input_rows':None,'knowledge':knowledge}
    rows=db.execute("SELECT * FROM intake_rows WHERE file_sha256=? ORDER BY CASE sheet WHEN '今天该回访' THEN 0 WHEN '近7天已逾期' THEN 1 WHEN '近3天将到期' THEN 2 WHEN '金卡30天内到期' THEN 3 ELSE 4 END,row_number",(source['sha256'],)).fetchall()
    tasks=[];anomalies=[];seen=set()
    for r in rows:
        payload=json.loads(r['local_payload']);codes=json.loads(r['anomaly_codes'])
        resolved=db.execute('SELECT * FROM intake_resolutions WHERE file_sha256=? AND sheet=? AND row_number=?',
                            (r['file_sha256'],r['sheet'],r['row_number'])).fetchone()
        resolution=json.loads(resolved['resolution_json']) if resolved and resolved['resolution_json'] else None
        payload=(resolution or {}).get('effective_payload',payload)
        candidates=db.execute('SELECT * FROM task_candidates WHERE task_key=?',(resolved['task_key'],)).fetchall() if resolved and resolved['rule_version']==RULE_VERSION else []
        blocking=[c for c in codes if c in CRITICAL_WARNINGS]
        if r['status']=='暂存待核对' or len(candidates)!=1 or blocking:
            informational=set((resolution or {}).get('codes',[])) | {
                'CARD_BUNDLE_LINK_UNAVAILABLE','CARD_REPORTED_VALIDITY_NOT_365_DAYS','CARD_START_DATE_INVALID',
                'NAME_ONLY_WEAK_MATCH','SAME_NAME_SEPARATE_IDENTITIES'}
            actual_errors=(resolution or {}).get('blocking_codes') or [c for c in codes if c not in informational]
            anomalies.append({'sheet':r['sheet'],'row_number':r['row_number'],'payload':payload,
                              'codes':actual_errors or ['TASK_EVENT_NOT_CONFIRMED'],
                              'action':'请核对具体项目、客户定位或日期格式；有效到期日及获准反推日期不会单独构成异常。'})
            continue
        candidate=candidates[0];key=candidate['task_key']
        if key in seen:continue
        seen.add(key)
        project=knowledge.projects.get(candidate['project_id'])
        if candidate['event_kind']=='service_completed' and candidate['local_vehicle_id']:
            latest=db.execute("SELECT MAX(event_date) FROM task_candidates WHERE local_customer_id=? AND local_vehicle_id=? AND project_id=? AND event_kind='service_completed'",
                              (candidate['local_customer_id'],candidate['local_vehicle_id'],candidate['project_id'])).fetchone()[0]
            if latest and latest>candidate['event_date']:
                anomalies.append({'sheet':r['sheet'],'row_number':r['row_number'],'payload':payload,
                                  'codes':['NEWER_SERVICE_EVENT_RECORDED'],'action':'已有同一车辆同项目的更新施工记录；旧任务保留历史，不再次生成待发送稿。'})
                continue
        due=resolution['due_date']
        if candidate['event_kind']!='membership_expiry':
            try:
                current=resolve_project(payload.get('project'),list(knowledge.projects.values()))
                if current['project_id']!=resolution['project_id'] or current['component_periods']!=resolution['component_periods']:
                    raise IntakeError('DSH_KNOWLEDGE_CYCLE_CONFLICT')
            except IntakeError as e:
                anomalies.append({'sheet':r['sheet'],'row_number':r['row_number'],'payload':payload,
                                  'codes':[e.code],'action':'知识规则自本次解析后发生变化，请重新核对；原始到期日及已有审核历史保留。'})
                continue
        context=knowledge.context(candidate['project_id'],STAGE_BY_TYPE[candidate['task_type']],
                                  service_date=resolution.get('service_date'),due_date=due,
                                  expiry_date=due if candidate['event_kind']=='membership_expiry' else None,resolution=resolution)
        if context.get('service_date') and context['service_date']<'2026-11-01':codes=sorted(set(codes+['HISTORICAL_SERVICE_REFERENCE_ONLY']))
        if register:
            with db:
                db.execute('INSERT OR IGNORE INTO followup_tasks(task_id,short_id,created_at,updated_at) VALUES(?,?,?,?)',
                           (key,'T-'+key[:16],now(),now()))
        current=db.execute('SELECT * FROM followup_tasks WHERE task_id=?',(key,)).fetchone()
        if not current:continue
        state=dict(current)
        drafts={d['variant']:dict(d) for d in db.execute('SELECT * FROM message_drafts WHERE task_id=? AND generation=?',(key,state['current_generation']))}
        if drafts and any(d['knowledge_hash']!=knowledge.fingerprint for d in drafts.values()):codes=sorted(set(codes+['DRAFT_POLICY_VERSION_CHANGED']))
        tasks.append({'candidate':dict(candidate),'state':state,'payload':payload,'codes':codes,'context':context,
                      'drafts':drafts,'source_sheet':r['sheet'],'source_row':r['row_number'],'resolution':resolution})
    return {'day':day,'source':dict(source),'tasks':tasks,'anomalies':anomalies,'input_rows':len(rows),'knowledge':knowledge}
