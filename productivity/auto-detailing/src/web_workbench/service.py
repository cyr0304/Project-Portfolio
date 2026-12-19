import hashlib,json,uuid
from datetime import datetime,date
from ..common import CHINA,RunLock,now
from ..errors import IntakeError
from ..email_ingestion.state import State
from ..database.workbench_schema import migrate
from ..followup_engine.daily_tasks import daily_snapshot,select_daily_file
from ..approval.import_reviews import parse_desired,validate_change,current_editable
from ..reporting.workbench import layout,labels,APPROVED
from ..email_ingestion.config import EXPECTED_SHEETS


def initialize(root):
    state=State(root/'data/database/ingestion.sqlite3')
    try:
        migrate(state.db)
        from ..data_import.task_resolution import ensure_resolution_schema
        ensure_resolution_schema(state.db)
        state.db.execute('''CREATE TABLE IF NOT EXISTS web_task_meta(
            task_id TEXT PRIMARY KEY REFERENCES followup_tasks,next_followup_at TEXT,
            closed INTEGER NOT NULL DEFAULT 0)''');state.db.commit()
    finally:state.close()


def items(db,root):
    """All registered history; tomorrow's missing report never hides old work."""
    found={};today=datetime.now(CHINA).date().isoformat()
    files=db.execute("SELECT f.* FROM files f WHERE f.status='processed' AND f.report_date>='2026-11-01' ORDER BY f.report_date DESC,f.received_at DESC").fetchall()
    anomalies=[];latest_day=None;today_received=False
    for f in files:
        if latest_day is None:latest_day=f['report_date']
        today_received|=f['report_date']==today
        snap=daily_snapshot(db,root,f['report_date'],f['sha256'],register=False)
        if f['report_date']==latest_day and not anomalies:anomalies=snap['anomalies']
        for t in snap['tasks']:
            key=t['state']['task_id']
            if key not in found:
                sources={r['sheet'] for r in db.execute('SELECT sheet FROM candidate_sources WHERE task_key=? AND file_sha256=?',(key,f['sha256']))}
                t['source_sheets']=[name for name in EXPECTED_SHEETS if name in sources] or [t['source_sheet']]
                t['source_day']=f['report_date'];t['last_seen']=f['report_date'];found[key]=t
    # The same cycle may move from upcoming to due/overdue sheets. Keep all
    # source tasks in SQLite, but show one contact workflow for that cycle.
    groups={}
    for t in found.values():
        c=t['candidate'];vid=c['local_vehicle_id'] or ''
        alias=db.execute('SELECT canonical_vehicle_id FROM vehicle_identity_aliases WHERE alias_vehicle_id=?',(vid,)).fetchone()
        if alias:vid=alias[0]
        if c['event_kind']=='membership_expiry':vid=''
        group=(c['local_customer_id'],vid,c['project_id'],t['context']['due_date'],c['event_kind']=='membership_expiry')
        groups.setdefault(group,[]).append(t)
    result={}
    for family in groups.values():
        def priority(t):
            s=t['state']
            m=db.execute('SELECT * FROM web_task_meta WHERE task_id=?',(s['task_id'],)).fetchone()
            return (bool(m and m['closed']) or s['review_status']=='拒绝发送',s['send_status']=='已人工发送',bool(s['contact_result']),bool(m and m['next_followup_at']),s['review_status'] in APPROVED,s['updated_at'])
        t=max(family,key=priority);t['last_seen']=max(x['source_day'] for x in family)
        latest_sources={name for x in family if x['source_day']==t['last_seen'] for name in x['source_sheets']}
        t['source_sheets']=[name for name in EXPECTED_SHEETS if name in latest_sources]
        t['related_tasks']=[x['state']['task_id'] for x in family]
        meta=db.execute('SELECT * FROM web_task_meta WHERE task_id=?',(t['state']['task_id'],)).fetchone()
        t['next_followup_at']=meta['next_followup_at'] if meta else None;t['closed']=bool(meta['closed']) if meta else False
        result[t['state']['task_id']]=t
    # If evidence was superseded by a later data correction, retain its saved
    # identity/history for inspection without approving against obsolete facts.
    for s in db.execute('SELECT * FROM followup_tasks'):
        if s['task_id'] in found:continue
        old=db.execute('SELECT r.snapshot_json,w.report_date FROM workbook_rows r JOIN workbooks w USING(workbook_id) WHERE r.task_id=? ORDER BY w.exported_at DESC LIMIT 1',(s['task_id'],)).fetchone()
        if not old:continue
        v=json.loads(old['snapshot_json']);result[s['task_id']]={'state':dict(s),'payload':{'name':v.get('name'),'plate':v.get('plate'),'phone':v.get('phone')},
            'context':{'project_name':v.get('project_name'),'due_date':v.get('due_date'),'stage':'历史记录'},'candidate':{'task_type':v.get('task_type')},
            'source_day':old['report_date'],'last_seen':old['report_date'],'codes':[],'drafts':{},'closed':True,'next_followup_at':None,'related_tasks':[s['task_id']],'unavailable':True}
    return result,anomalies,{'today':today,'latest_report_date':latest_day,'today_received':today_received}


def serialize(t,detail=False):
    s=t['state'];p=t['payload'];c=t['context']
    closed=t['closed'] or s['review_status']=='拒绝发送' or s['contact_result'] in ['已完成消费','暂不需要']
    bucket='history' if closed else 'booked' if s['contact_result']=='已预约' else 'followup' if s['send_status']=='已人工发送' or s['contact_result'] else 'send' if s['review_status'] in APPROVED else 'review'
    value={'id':s['task_id'],'short_id':s['short_id'],'name':p.get('name') or '未登记姓名',
           'plate':p.get('plate') or p.get('vehicle_plate_note') or '', 'phone':p.get('phone') or '',
           'project':c['project_name'],'task_type':t['candidate']['task_type'],'due_date':c['due_date'],
           'source_day':t['source_day'],'last_seen':t['last_seen'],'bucket':bucket,'review_status':s['review_status'],
           'source_sheets':t.get('source_sheets',[]),
           'send_status':s['send_status'],'contact_result':s['contact_result'],'next_followup_at':t['next_followup_at'],
           'appointment_at':s['appointment_at'],'row_version':s['row_version'],'closed':t['closed'],
           'risk':labels(t['codes']),'stage':c['stage']}
    value['unavailable']=t.get('unavailable',False)
    if value['unavailable']:value['risk']='业务依据已变化，本条保留历史，不直接继续审核。'
    if detail:
        value['editable']={**current_editable(s),'operator':s['reviewed_by']}
        value['drafts']={k:{'text':d['local_text'],'provider':d['provider']} for k,d in t['drafts'].items()}
    return value


def board(db,root):
    all_items,anomalies,meta=items(db,root)
    return {**meta,'report_dates':[r[0] for r in db.execute("SELECT DISTINCT report_date FROM files WHERE status='processed' AND report_date IS NOT NULL ORDER BY report_date DESC")],'tasks':[serialize(t) for t in all_items.values()],
            'anomalies':[{'sheet':a['sheet'],'row':a['row_number'],'name':a['payload'].get('name') or '',
                          'plate':a['payload'].get('plate') or '', 'phone':a['payload'].get('phone') or '',
                          'project':a['payload'].get('project') or '', 'reason':labels(a['codes'])} for a in anomalies],
            'options':{**{k:layout(root)[k] for k in ['review_statuses','send_statuses','contact_results']},'source_categories':list(EXPECTED_SHEETS)}}


def report_list(db,root,day,file_hash=None):
    """Original list membership, including held/closed rows; current status separately."""
    try:
        if date.fromisoformat(day).isoformat()!=day:raise ValueError()
    except (TypeError,ValueError):raise IntakeError('REPORT_DATE_INVALID') from None
    versions=db.execute("SELECT * FROM files WHERE report_date=? AND status='processed' ORDER BY received_at DESC,sha256",(day,)).fetchall()
    choices=[{'file_hash':f['sha256'],'received_at':f['received_at']} for f in versions]
    equivalent=False
    try:source=select_daily_file(db,day,file_hash)
    except IntakeError as e:
        if e.code!='LATEST_REPORT_VERSION_AMBIGUOUS_USE_FILE_HASH':raise
        from ..data_import.workbook import read_workbook
        from ..common import local_path
        contents=[]
        for f in versions:
            raw=local_path(root,f['inbox_path']).read_bytes()
            if hashlib.sha256(raw).hexdigest()!=f['sha256']:raise IntakeError('LOCAL_SOURCE_HASH_CHANGED')
            contents.append(read_workbook(raw))
        equivalent=all(value==contents[0] for value in contents)
        if not equivalent:
            return {'report_date':day,'received':True,'rows':[],'sheet_counts':{s:0 for s in EXPECTED_SHEETS},
                    'versions':choices,'requires_version_selection':True,'equivalent_versions':False}
        # Identical five-sheet cell values; stable representative, not a claimed latest revision.
        source=versions[0]
    if not source:return {'report_date':day,'received':False,'rows':[],'sheet_counts':{s:0 for s in EXPECTED_SHEETS}}
    current,_,_=items(db,root)
    lookup={related:t for t in current.values() for related in t['related_tasks']}
    rows=[];counts={s:0 for s in EXPECTED_SHEETS}
    for sheet in EXPECTED_SHEETS:
        for r in db.execute('SELECT * FROM intake_rows WHERE file_sha256=? AND sheet=? ORDER BY row_number',(source['sha256'],sheet)):
            resolved=db.execute('SELECT * FROM intake_resolutions WHERE file_sha256=? AND sheet=? AND row_number=?',(source['sha256'],sheet,r['row_number'])).fetchone()
            resolution=json.loads(resolved['resolution_json']) if resolved and resolved['resolution_json'] else {}
            payload=resolution.get('effective_payload') or json.loads(r['local_payload'])
            t=lookup.get(resolved['task_key']) if resolved else None
            state=serialize(t) if t else None
            rows.append({'sheet':sheet,'row':r['row_number'],'name':payload.get('name') or '未登记姓名',
                         'plate':payload.get('plate') or '', 'phone':payload.get('phone') or '',
                         'project':payload.get('project') or payload.get('card_type') or '资料未写',
                         'due_date':resolution.get('due_date'),'task_id':state['id'] if state else None,
                         'current_status':('已归档' if state['bucket']=='history' else state['contact_result'] or state['review_status']) if state else '待核对 / 尚无当前工作流',
                         'send_status':state['send_status'] if state else None,
                         'reason':labels(resolution.get('blocking_codes') or json.loads(r['anomaly_codes'])) if not state else '',
                         'read_only':not state or state['unavailable']})
            counts[sheet]+=1
    return {'report_date':day,'received':True,'rows':rows,'sheet_counts':counts,
            'historical_reference':day<'2026-11-01','total_rows':len(rows),'versions':choices,
            'selected_file_hash':source['sha256'],'equivalent_versions':equivalent,'requires_version_selection':False}


def detail(db,root,key):
    current,_,_=items(db,root)
    if key not in current:raise IntakeError('TASK_NOT_AVAILABLE_REFRESH')
    t=current[key];value=serialize(t,True);history=[]
    for related in t['related_tasks']:
        for r in db.execute('SELECT * FROM review_records WHERE task_id=?',(related,)):
            history.append({'at':r['at'],'kind':'审核','status':r['new_status'],'operator':r['operator'],'note':r['final_text']})
        for r in db.execute('SELECT * FROM contact_records WHERE task_id=?',(related,)):
            history.append({'at':r['at'],'kind':'回访','status':r['result'] or r['send_status'],'operator':r['operator'],'note':r['staff_note'] or ''})
    value['history']=sorted(history,key=lambda r:r['at'],reverse=True)
    return value


def export_snapshot(db,root):
    """All dates, including history; a read-only export, never a new inbox."""
    import io
    from openpyxl import Workbook
    all_items,anomalies,meta=items(db,root);book=Workbook();book.remove(book.active)
    def sheet(name,headers,rows):
        s=book.create_sheet(name);s.append(headers)
        for values in rows:s.append(values)
        for row in s:
            for cell in row:
                if isinstance(cell.value,str):cell.data_type='s'
        s.freeze_panes='A2';s.auto_filter.ref=s.dimensions
        for col in s.columns:s.column_dimensions[col[0].column_letter].width=22
    rows=[]
    for t in all_items.values():
        v=serialize(t,True);s=v['editable']
        rows.append([v['short_id'],v['name'],v['plate'],v['phone'],v['project'],v['due_date'],v['last_seen'],v['review_status'],v['send_status'],s['sent_at'],v['contact_result'],v['appointment_at'],v['next_followup_at'],s['consumption_amount'],s['staff_note'],s['operator'],s['final_text'] or t['drafts'].get(s['selected_variant'],{}).get('local_text',''),v['id']])
    sheet('全部任务',['任务编号','客户姓名','车牌','手机','项目','回访或到期日','最近名单日期','审核状态','发送状态','发送时间','反馈','预约时间','下次跟进','消费登记金额','备注','操作员工','最终或所选话术','完整任务ID'],rows)
    sheet('审核历史',['任务ID','审核时间','原状态','新状态','操作员工','实际话术'],[[r['task_id'],r['at'],r['previous_status'],r['new_status'],r['operator'],r['final_text']] for r in db.execute('SELECT * FROM review_records ORDER BY review_id')])
    sheet('回访历史',['任务ID','记录时间','发送状态','发送时间','反馈','备注','预约时间','金额','操作员工'],[[r[k] for k in ['task_id','at','send_status','sent_at','result','staff_note','appointment_at','consumption_amount','operator']] for r in db.execute('SELECT * FROM contact_records ORDER BY contact_id')])
    sheet('数据异常',['来源表','原行号','项目','核对事项'],[[a['sheet'],a['row_number'],a['payload'].get('project'),labels(a['codes'])] for a in anomalies])
    sheet('说明',['项目','说明'],[['导出日期',meta['today']],['范围','所有日期任务及完整审核/回访历史；包含历史待办'],['用途','仅供留档，不作为晨报重新导入，也不通过这份汇总回读审核'],['主记录','本地SQLite数据库；完整恢复请使用数据库备份'],['消费登记','员工回访登记，不代替SCRM原始经营账目']])
    out=io.BytesIO();book.save(out);book.close();return out.getvalue()


def save(root,key,payload):
    from ..approval.import_reviews import timestamp
    with RunLock(root):
        state=State(root/'data/database/ingestion.sqlite3')
        try:
            db=state.db;current,_,_=items(db,root)
            if key not in current:raise IntakeError('TASK_NOT_AVAILABLE_REFRESH')
            item=current[key];s=item['state']
            if item.get('unavailable'):raise IntakeError('TASK_NOT_AVAILABLE_REFRESH')
            if type(payload.get('row_version')) is not int or payload['row_version']!=s['row_version']:raise IntakeError('STALE_WORKBOOK_CONFLICT_EXPORT_LATEST')
            definition=layout(root)
            allowed=set(definition['editable_keys'])|{'row_version','next_followup_at','closed'}
            if set(payload)-allowed:raise IntakeError('READONLY_TASK_FIELDS_CHANGED')
            if type(payload.get('closed',False)) is not bool:raise IntakeError('REVIEW_ENUM_INVALID')
            d=parse_desired(payload,definition);next_at=timestamp(payload.get('next_followup_at'));closed=payload.get('closed',False)
            if s['send_status']=='已人工发送' and d['send_status']=='已人工发送':
                sent_at=timestamp(s['sent_at'])
                # Older pages may return the timestamp shown in a minute-resolution input.
                if d['sent_at']==sent_at or (sent_at and payload.get('sent_at')==sent_at[:16]):
                    d['sent_at']=s['sent_at']
                else:
                    raise IntakeError('SENT_TIME_IS_IMMUTABLE')
            changed=any(d[k]!=v for k,v in current_editable(s).items()) or next_at!=item['next_followup_at'] or closed!=item['closed']
            if not changed:return {'saved':True,'changed':False,'task':detail(db,root,key)}
            validate_change(s,d,item)
            if d['review_status'] in APPROVED and any(x['knowledge_hash']!=item['drafts'][d['selected_variant']]['knowledge_hash'] for x in item['drafts'].values()):raise IntakeError('KNOWLEDGE_CHANGED_REGENERATE_BEFORE_REVIEW')
            from ..ai_message.knowledge import Knowledge
            if d['review_status'] in APPROVED and any(x['knowledge_hash']!=Knowledge(root).fingerprint for x in item['drafts'].values()):raise IntakeError('KNOWLEDGE_CHANGED_REGENERATE_BEFORE_REVIEW')
            selected=item['drafts'].get(d['selected_variant'],{}).get('local_text','');text=d['final_text'] or selected
            event='web:'+str(uuid.uuid4());at=now()
            review_change=any(s[k]!=d[k] for k in ['review_status','selected_variant','final_text'])
            contact_change=any(s[k]!=d[k] for k in ['send_status','sent_at','contact_result','staff_note','appointment_at','consumption_amount'])
            with db:
                cursor=db.execute('''UPDATE followup_tasks SET selected_variant=?,review_status=?,final_text=?,send_status=?,sent_at=?,contact_result=?,staff_note=?,appointment_at=?,consumption_amount=?,reviewed_by=?,row_version=row_version+1,updated_at=? WHERE task_id=? AND row_version=?''',
                    (d['selected_variant'],d['review_status'],d['final_text'],d['send_status'],d['sent_at'],d['contact_result'],d['staff_note'],d['appointment_at'],d['consumption_amount'],d['operator'] if review_change else s['reviewed_by'],at,key,s['row_version']))
                if cursor.rowcount!=1:raise IntakeError('CONCURRENT_REVIEW_CONFLICT')
                db.execute('INSERT OR REPLACE INTO web_task_meta VALUES(?,?,?)',(key,next_at,int(closed)))
                if review_change:db.execute('''INSERT INTO review_records(task_id,previous_status,new_status,final_text,operator,workbook_id,at,variant,draft_generation) VALUES(?,?,?,?,?,?,?,?,?)''',
                    (key,s['review_status'],d['review_status'],text,d['operator'],event,at,d['selected_variant'],s['current_generation']))
                if contact_change or next_at!=item['next_followup_at'] or closed!=item['closed']:
                    note=d['staff_note']
                    if next_at!=item['next_followup_at']:note+='；下次跟进：'+str(next_at or '清除')
                    if closed!=item['closed']:note+='；工作状态：'+('完成归档' if closed else '重新跟进')
                    db.execute('''INSERT INTO contact_records(task_id,send_status,sent_at,result,staff_note,appointment_at,consumption_amount,operator,workbook_id,at,reviewed_message) VALUES(?,?,?,?,?,?,?,?,?,?,?)''',
                        (key,d['send_status'],d['sent_at'],d['contact_result'],note,d['appointment_at'],d['consumption_amount'],d['operator'],event,at,text))
            return {'saved':True,'changed':True,'task':detail(db,root,key)}
        finally:state.close()
