import json
import hashlib
from collections import Counter
from datetime import date,timedelta
from pathlib import Path
from ..common import json_bytes,now,write_once
from ..errors import IntakeError
from ..project_matching.customers import CustomerMatcher,Match
from .workbook import parse_date
from .field_semantics import interpret_fields
from .task_resolution import (RULE_VERSION,catalog_at,ensure_resolution_schema,
                              project_resolution,validated_cycle)

# These are aliases, not a claim that future DSH headers are fixed.
FIELD_ALIASES={
 'plate':['车牌号','车牌'], 'name':['车主','客户姓名','姓名'], 'phone':['手机','手机号','联系电话'],
 'project':['项目','施工项目','服务项目'], 'service_date':['上次施工','上次施工日期','实际施工日期'],
 'cycle_days':['采用周期(天)','周期(天)','回访周期','回访周期天数'],
 'due_date':['应回访日','应回访日期','到期日','到期日期'], 'card_expiry':['到期日','会员卡到期日期'],
 'card_number':['卡号'], 'card_start':['办卡日期'], 'overdue_days':['超期(天)','逾期天数','过期天数'],
 'remaining_days':['剩余天数'],
 'card_type':['会员卡类型','卡类型','会员类型','项目或卡类型'],
}
TYPES={'今天该回访':'项目周期回访','近7天已逾期':'项目逾期回访','近3天将到期':'项目即将到期回访',
       '金卡30天内到期':'金卡即将到期提醒','金卡已过期90天内':'金卡已过期唤醒'}


def field_positions(headers,sheet):
    h=[str(x or '').strip().replace('（','(').replace('）',')') for x in headers]
    positions={}
    for key,aliases in FIELD_ALIASES.items():
        found=[i for i,x in enumerate(h) if x in aliases]
        if len(found)>1: raise IntakeError('AMBIGUOUS_HEADER_MAPPING')
        if found: positions[key]=found[0]
    if sheet=='近3天将到期' and 'due_date' not in positions:
        if '日期' in h: positions['unconfirmed_date']=h.index('日期')
    if not any(x in positions for x in ['plate','phone','name','project','card_type']): raise IntakeError('IDENTITY_HEADERS_MISSING')
    if sheet.startswith('金卡'):
        if not any(x in positions for x in ['card_expiry','due_date','unconfirmed_date']): raise IntakeError('CARD_EXPIRY_HEADER_MISSING')
    elif not any(x in positions for x in ['project','name','card_type']): raise IntakeError('PROJECT_HEADER_MISSING')
    return positions


def candidate_key(customer_id,vehicle_id,project_id,event_date,task_type,event_kind='service_completed'):
    raw=json.dumps([customer_id,vehicle_id or '',project_id,event_kind,event_date,task_type],ensure_ascii=False,separators=(',',':'))
    return hashlib.sha256(raw.encode()).hexdigest()


def inspect_rows(sheets,db,root,file_hash,file_day):
    """Resolve local source rows without changing source files or review history."""
    ensure_resolution_schema(db)
    catalog=catalog_at(root)
    bundle_names=[b['name'] for b in json.loads((Path(root)/'knowledge/normalized/bundle_catalog.json').read_text(encoding='utf-8'))['items']]
    prepared=[]; sheet_counts={}; positions_by_sheet={}
    for sheet,rows in sheets.items():
        positions=field_positions(rows[0],sheet); positions_by_sheet[sheet]=positions
        sheet_counts[sheet]=len(rows)-1
        for number,row in enumerate(rows[1:],2):
            payload={k:row[i] if i<len(row) else None for k,i in positions.items()}
            prepared.append((sheet,number,payload,interpret_fields(payload,sheet,catalog,bundle_names)))
    project_labels=[n for p in catalog for n in [p['name']]+p.get('aliases',[])]+bundle_names
    matcher=CustomerMatcher(db,project_labels);matcher.reclassify_registered_names();matches={}
    # Resolve strong evidence before name-only rows, so duplicate names can be detected.
    order=sorted(range(len(prepared)),key=lambda i:not bool(prepared[i][3]['effective_payload'].get('phone') or prepared[i][3]['effective_payload'].get('plate')))
    for i in order:
        semantics=prepared[i][3];p=semantics['effective_payload']
        matches[i]=Match(None,None,semantics['blocking_codes']) if semantics['blocking_codes'] else matcher.resolve(p.get('plate'),p.get('phone'),p.get('name'))
        if matches[i].customer_id and p.get('vehicle_plate_candidates'):
            if not p.get('phone'):semantics['codes'].append('MEMBERSHIP_VEHICLE_ASSOCIATION_PENDING')
            for plate in p['vehicle_plate_candidates'] if p.get('phone') else []:
                vehicle_match=matcher.resolve(plate,p.get('phone'),p.get('name'))
                if vehicle_match.customer_id!=matches[i].customer_id:
                    semantics['codes'].append('MEMBERSHIP_VEHICLE_ASSOCIATION_PENDING')
    issues=Counter(); new_candidates=0; source_links=0; held=0
    for i,(sheet,number,raw_payload,semantics) in enumerate(prepared):
        p=semantics['effective_payload']
        matched=matches[i];warnings=list(matched.warnings)+semantics['codes'];blocking=list(semantics['blocking_codes'])
        if not matched.customer_id: blocking.extend(warnings or ['CUSTOMER_IDENTIFIER_MISSING'])
        if file_day<'2026-11-01': warnings.append('BEFORE_DATA_QUALITY_BASELINE')
        for value in raw_payload.values():
            if isinstance(value,str) and value.startswith('='): blocking.append('FORMULA_IN_BUSINESS_FIELD')
        task_type=TYPES[sheet]; event=None; project=None; resolution=None;key=None;event_kind='service_completed'
        if semantics['is_membership']:
            card=p.get('card_type') or '会员卡'
            event_kind='membership_expiry';project={'project_id':'MEMBER_GOLD' if card=='金卡' else 'MEMBER_'+hashlib.sha256(card.encode()).hexdigest()[:20]}
            try: event=parse_date(p.get('card_expiry') or p.get('due_date') or p.get('unconfirmed_date'))
            except IntakeError: blocking.append('CARD_EXPIRY_DATE_INVALID')
            if not event: blocking.append('CARD_EXPIRY_DATE_MISSING')
            warnings.append('CARD_BUNDLE_LINK_UNAVAILABLE')
            if event:
                delta=(date.fromisoformat(event)-date.fromisoformat(file_day)).days
                if (sheet=='金卡30天内到期' and not 0<=delta<=30) or (sheet=='金卡已过期90天内' and not -90<=delta<0):
                    warnings.append('CARD_WINDOW_MISMATCH_SOURCE_DUE_USED')
                task_type=('金卡' if card=='金卡' else '会员卡')+('即将到期提醒' if delta>=0 else '已过期唤醒')
                if p.get('card_start'):
                    try:
                        start=parse_date(p['card_start'])
                        if start and date.fromisoformat(start)>date.fromisoformat(event): warnings.append('CARD_DATE_ORDER_INVALID')
                        # Record a discrepancy; the actual expiry is NEVER overwritten.
                        elif start and (date.fromisoformat(event)-date.fromisoformat(start)).days!=365:
                            warnings.append('CARD_REPORTED_VALIDITY_NOT_365_DAYS')
                    except IntakeError: warnings.append('CARD_START_DATE_INVALID')
            resolution={'project_id':project['project_id'],'project_ids':[],'project_names':[card], 'card_type':card,
                        'followup_days':None,'service_date':None,'reference_date':None,
                        'due_date':event,'date_basis':'membership_expiry','rule_version':RULE_VERSION}
        else:
            try:
                resolution=project_resolution(p,sheet,file_day,catalog)
                project={'project_id':resolution['project_id']}
                task_type=resolution['task_type']
                warnings.extend(resolution['codes'])
                if resolution['date_basis']=='actual_service':event=resolution['service_date']
                else:event=resolution['due_date'];event_kind='scheduled_due'
            except IntakeError as e:blocking.append(e.code)
        resolution=resolution or {}
        resolution.update(effective_payload=p,field_evidence=semantics['evidence'],field_codes=semantics['codes'],blocking_codes=sorted(set(blocking)))
        all_codes=sorted(set(warnings+blocking)); issues.update(all_codes)
        status='暂存待核对' if blocking else '候选任务待人工核对'
        if blocking: held+=1
        else:
            key=candidate_key(matched.customer_id,matched.vehicle_id,project['project_id'],event,task_type,event_kind)
            if event_kind=='membership_expiry':
                old=db.execute("SELECT task_key FROM task_candidates WHERE local_customer_id=? AND project_id=? AND event_kind='membership_expiry' AND event_date=? AND task_type=? ORDER BY created_at,task_key LIMIT 1",
                               (matched.customer_id,project['project_id'],event,task_type)).fetchone()
                if old:key=old['task_key']
            if event_kind!='membership_expiry':
                # Added actual dates must not duplicate a due-only task/review.
                vids=matcher.vehicle_ids(matched.vehicle_id) or ['']
                placeholders=','.join('?' for _ in vids)
                existing=db.execute("SELECT * FROM task_candidates WHERE local_customer_id=? AND COALESCE(local_vehicle_id,'') IN ("+placeholders+") AND project_id=? AND task_type=? ORDER BY created_at,task_key",
                                    (matched.customer_id,*vids,project['project_id'],task_type)).fetchall()
                for old in existing:
                    if old['event_kind']=='scheduled_due':old_due=old['event_date']
                    elif old['event_kind']=='service_completed' and resolution['followup_days']:
                        old_due=(date.fromisoformat(old['event_date'])+timedelta(days=resolution['followup_days'])).isoformat()
                    else:continue
                    if old_due==resolution['due_date']:
                        key=old['task_key'];break
            cursor=db.execute('INSERT OR IGNORE INTO task_candidates(task_key,local_customer_id,local_vehicle_id,project_id,event_kind,event_date,task_type,created_at) VALUES(?,?,?,?,?,?,?,?)',
                             (key,matched.customer_id,matched.vehicle_id,project['project_id'],event_kind,event,task_type,now()))
            new_candidates+=cursor.rowcount
            source_links+=db.execute('INSERT OR IGNORE INTO candidate_sources VALUES(?,?,?,?)',(key,file_hash,sheet,number)).rowcount
        old=db.execute('SELECT local_customer_id,local_vehicle_id FROM intake_rows WHERE file_sha256=? AND sheet=? AND row_number=?',(file_hash,sheet,number)).fetchone()
        if old and (old['local_customer_id'],old['local_vehicle_id'])!=(matched.customer_id,matched.vehicle_id):
            db.execute('INSERT INTO intake_identity_changes(file_sha256,sheet,row_number,previous_customer_id,previous_vehicle_id,new_customer_id,new_vehicle_id,rule_version,at) VALUES(?,?,?,?,?,?,?,?,?)',
                       (file_hash,sheet,number,old['local_customer_id'],old['local_vehicle_id'],matched.customer_id,matched.vehicle_id,RULE_VERSION,now()))
        db.execute('INSERT INTO intake_rows VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(file_sha256,sheet,row_number) DO UPDATE SET status=excluded.status,anomaly_codes=excluded.anomaly_codes,local_customer_id=excluded.local_customer_id,local_vehicle_id=excluded.local_vehicle_id',
                   (file_hash,sheet,number,matched.customer_id,matched.vehicle_id,status,
                    json.dumps(all_codes),json.dumps(raw_payload,ensure_ascii=False,default=str)))
        db.execute('INSERT INTO intake_resolutions VALUES(?,?,?,?,?,?) ON CONFLICT(file_sha256,sheet,row_number) DO UPDATE SET rule_version=excluded.rule_version,resolution_json=excluded.resolution_json,task_key=excluded.task_key',
                   (file_hash,sheet,number,RULE_VERSION,json.dumps(resolution,ensure_ascii=False,default=str) if resolution else None,key))
    return {'rows':len(prepared),'sheets':sheet_counts,'new_candidate_tasks':new_candidates,
            'source_links_added':source_links,'held_rows':held,'anomalies':dict(issues),
            'rule_version':RULE_VERSION,'note':'原始附件只读；推算日期仅作调度参考，全部待人工审核；未发送消息。'}


def process_pending(state,root):
    from .workbook import read_workbook
    ensure_resolution_schema(state.db)
    files=state.db.execute("SELECT * FROM files WHERE status IN ('downloaded','processing_failed') OR (status='processed' AND NOT EXISTS(SELECT 1 FROM rule_revalidations v WHERE v.file_sha256=files.sha256 AND v.rule_version=?)) ORDER BY report_date DESC,received_at DESC",(RULE_VERSION,)).fetchall()
    output=[]
    for f in files:
        p=Path(root)/f['inbox_path']
        try:
            data=p.read_bytes()
            if hashlib.sha256(data).hexdigest()!=f['sha256']: raise IntakeError('LOCAL_SOURCE_HASH_CHANGED')
            sheets=read_workbook(data)
            summary_path=Path(root)/'data/processed'/f"{f['sha256']}.json"
            archive=Path(root)/'data/archive'/f['sha256']/f['original_filename']
            with state.db:
                # A failed transaction rolls back identities, candidates and row states together.
                summary=inspect_rows(sheets,state.db,root,f['sha256'],f['report_date'])
                write_once(archive,data)
                # Safe summary contains no customer identifiers or customer row payloads.
                encoded=json_bytes(summary)
                if summary_path.exists():
                    # Crash recovery may recompute counts; preserve the original inspection summary.
                    old=json.loads(summary_path.read_text(encoding='utf-8'))
                    if old.get('rows')!=summary['rows']: raise IntakeError('LOCAL_SUMMARY_CONFLICT')
                else: write_once(summary_path,encoded)
                state.db.execute("UPDATE files SET status='processed',archive_path=?,error_code=NULL,processed_at=? WHERE sha256=?",
                                 (str(archive.relative_to(root)),now(),f['sha256']))
                state.db.execute('INSERT OR IGNORE INTO rule_revalidations VALUES(?,?,?,?)',
                                 (f['sha256'],RULE_VERSION,now(),json.dumps(summary,ensure_ascii=False)))
            output.append(summary)
        except IntakeError as e:
            with state.db: state.db.execute("UPDATE files SET status=?,error_code=? WHERE sha256=?",('processed' if f['status']=='processed' else 'processing_failed',e.code,f['sha256']))
            output.append({'error_code':e.code})
        except (OSError,ValueError,KeyError):
            with state.db: state.db.execute("UPDATE files SET status=?,error_code='LOCAL_PROCESSING_ERROR' WHERE sha256=?",('processed' if f['status']=='processed' else 'processing_failed',f['sha256']))
            output.append({'error_code':'LOCAL_PROCESSING_ERROR'})
    return output
