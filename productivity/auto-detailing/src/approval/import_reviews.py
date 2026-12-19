import hashlib
import io
import json
from datetime import date,datetime,timedelta
from decimal import Decimal,InvalidOperation
from pathlib import Path
from openpyxl import load_workbook
from ..common import now,CHINA
from ..data_import.workbook import inspect_bytes
from ..errors import IntakeError
from ..ai_message.safety import validate_generated_message,INFORMAL_ADDRESS
from ..reporting.workbench import SHEETS,APPROVED,layout,immutable_hash
from ..followup_engine.daily_tasks import daily_snapshot


def timestamp(value):
    if value in [None,'']:return None
    if isinstance(value,date) and not isinstance(value,datetime):raise IntakeError('TIME_OF_DAY_REQUIRED')
    try:
        parsed=value if isinstance(value,datetime) else datetime.fromisoformat(str(value).strip())
        if not isinstance(value,datetime) and len(str(value).strip())<=10:raise ValueError()
        if parsed.tzinfo is None:parsed=parsed.replace(tzinfo=CHINA)
        return parsed.astimezone(CHINA).isoformat(timespec='seconds')
    except ValueError:raise IntakeError('REVIEW_DATETIME_INVALID') from None


def money(value):
    if value in [None,'']:return None
    try:
        amount=Decimal(str(value))
        if not amount.is_finite() or not 0<=amount<=100000000 or amount.as_tuple().exponent < -2:raise ValueError()
        return format(amount.quantize(Decimal('0.01')),'f')
    except (InvalidOperation,ValueError):raise IntakeError('CONSUMPTION_AMOUNT_INVALID') from None


def parse_desired(values,definition):
    d={key:str(values.get(key) or '').strip() for key in definition['editable_keys'] if key not in ['sent_at','appointment_at','consumption_amount']}
    d['sent_at']=timestamp(values.get('sent_at'));d['appointment_at']=timestamp(values.get('appointment_at'))
    d['consumption_amount']=money(values.get('consumption_amount'))
    if d['review_status'] not in definition['review_statuses'] or d['send_status'] not in definition['send_statuses'] or d['selected_variant'] not in ['默认','简短','亲切']:
        raise IntakeError('REVIEW_ENUM_INVALID')
    if d['contact_result'] and d['contact_result'] not in definition['contact_results']:raise IntakeError('CONTACT_RESULT_INVALID')
    if len(d['operator'])>60 or len(d['staff_note'])>2000 or len(d['final_text'])>800:raise IntakeError('REVIEW_TEXT_LENGTH_LIMIT')
    return d


def current_editable(state):
    return {k:state[k] for k in ['selected_variant','review_status','final_text','send_status','sent_at','contact_result','staff_note','appointment_at','consumption_amount']}


def validate_change(current,d,item):
    if not d['operator']:raise IntakeError('REVIEW_OPERATOR_REQUIRED')
    approved=d['review_status'] in APPROVED
    if approved and not item['drafts']:raise IntakeError('CANNOT_APPROVE_WITHOUT_DRAFT')
    if current['send_status']=='已人工发送':
        if d['send_status']!='已人工发送' or d['sent_at']!=current['sent_at']:raise IntakeError('SENT_RECORD_CANNOT_REENTER_SEND_QUEUE')
        if any(d[k]!=current[k] for k in ['review_status','final_text','selected_variant']):raise IntakeError('SENT_MESSAGE_IS_IMMUTABLE')
    if approved:
        base=item['drafts'][d['selected_variant']]['local_text']
        if d['review_status']=='修改后通过' and not d['final_text']:raise IntakeError('EDITED_APPROVAL_REQUIRES_FINAL_TEXT')
        if d['review_status']=='审核通过' and d['final_text'] and d['final_text']!=base:
            raise IntakeError('CHANGED_MESSAGE_REQUIRES_EDITED_APPROVAL')
        final=d['final_text'] or base
        if INFORMAL_ADDRESS.search(final):raise IntakeError('INFORMAL_CUSTOMER_ADDRESS_FORBIDDEN')
        probe=final
        # Local customer tokens never cross the API boundary. Removing them here
        # avoids confusing a known identifier with an invented business number.
        for key in ['name','phone','plate']:
            token=str(item['payload'].get(key) or '').strip()
            if token:probe=probe.replace(token,'')
        if validate_generated_message(probe,item['context'],require_placeholder=False):raise IntakeError('FINAL_MESSAGE_POLICY_VIOLATION')
    if d['send_status']!='未发送' and not approved:raise IntakeError('UNREVIEWED_TASK_CANNOT_HAVE_SEND_STATUS')
    if d['send_status']=='已人工发送':
        if not d['sent_at']:raise IntakeError('MANUAL_SENT_TIME_REQUIRED')
        if datetime.fromisoformat(d['sent_at'])>datetime.now(CHINA)+timedelta(minutes=5):raise IntakeError('MANUAL_SENT_TIME_IN_FUTURE')
    elif d['sent_at']:raise IntakeError('SENT_TIME_REQUIRES_MANUAL_SENT_STATUS')
    if d['contact_result'] and not approved:raise IntakeError('REVIEW_BEFORE_CONTACT_RESULT')
    if d['contact_result']=='已预约' and not d['appointment_at']:raise IntakeError('APPOINTMENT_TIME_REQUIRED')
    if d['consumption_amount'] is not None and d['contact_result']!='已完成消费':raise IntakeError('AMOUNT_REQUIRES_COMPLETED_CONSUMPTION')


def import_reviews(db,root,path):
    data=Path(path).read_bytes();file_hash=hashlib.sha256(data).hexdigest()
    previous=db.execute('SELECT * FROM review_imports WHERE file_hash=?',(file_hash,)).fetchone()
    if previous:
        report=db.execute('SELECT report_date FROM workbooks WHERE workbook_id=?',(previous['workbook_id'],)).fetchone()
        return {'already_imported':True,'changed_rows':0,'reviewed_file_preserved':True,'report_date':report['report_date']}
    inspect_bytes(data)
    definition=layout(root)
    book=load_workbook(io.BytesIO(data),read_only=True,data_only=False,keep_links=False)
    changes=[];errors=[];seen=set()
    try:
        if book.sheetnames!=SHEETS:raise IntakeError('REVIEW_WORKBOOK_SHEETS_INVALID')
        workbook_id=str(book[SHEETS[0]]['B2'].value or '')
        wb=db.execute('SELECT * FROM workbooks WHERE workbook_id=?',(workbook_id,)).fetchone()
        if not wb:raise IntakeError('UNREGISTERED_REVIEW_WORKBOOK')
        for sheet in book:
            if sheet['B2'].value!=workbook_id or sheet['A2'].value!=wb['report_date'] or sheet['D2'].value!='AutoDetailingAI/workbench/v1':
                raise IntakeError('REVIEW_WORKBOOK_METADATA_CHANGED')
        snapshot=daily_snapshot(db,root,wb['report_date'],wb['source_sha256'],register=False)
        available={t['state']['task_id']:t for t in snapshot['tasks']}
        for name in SHEETS[:2]:
            sheet=book[name]
            headers=[c.value for c in sheet[4]]
            expected=[c[0] for c in definition['task_columns']]
            if headers!=expected:raise IntakeError('REVIEW_HEADERS_CHANGED')
            for row in sheet.iter_rows(min_row=5):
                if not any(c.value is not None for c in row):continue
                number=row[0].row
                try:
                    if any(c.data_type=='f' for c in row):raise IntakeError('FORMULAS_IN_TASK_ROWS_FORBIDDEN')
                    values={definition['task_columns'][i][1]:c.value for i,c in enumerate(row)}
                    key=str(values.get('task_id') or '')
                    if key in seen:raise IntakeError('TASK_REPEATED_IN_REVIEW_WORKBOOK')
                    seen.add(key)
                    manifest=db.execute('SELECT * FROM workbook_rows WHERE workbook_id=? AND task_id=?',(workbook_id,key)).fetchone()
                    if not manifest or key not in available:raise IntakeError('UNKNOWN_TASK_OR_CHANGED_BUSINESS_EVIDENCE')
                    if immutable_hash(values,definition)!=manifest['immutable_hash']:raise IntakeError('READONLY_TASK_FIELDS_CHANGED')
                    item=available[key];current=item['state'];desired=parse_desired(values,definition)
                    changed=any(desired[k]!=v for k,v in current_editable(current).items())
                    if not changed:continue
                    if desired['review_status'] in APPROVED and any(d['knowledge_hash']!=snapshot['knowledge'].fingerprint for d in item['drafts'].values()):
                        raise IntakeError('KNOWLEDGE_CHANGED_REGENERATE_BEFORE_REVIEW')
                    # A copied workbook retains its original row version. Never let
                    # an older copy silently overwrite a newer employee decision.
                    if current['row_version']!=manifest['exported_version']:raise IntakeError('STALE_WORKBOOK_CONFLICT_EXPORT_LATEST')
                    validate_change(current,desired,item)
                    changes.append((key,current,desired,manifest))
                except IntakeError as e:errors.append({'sheet':name,'row':number,'code':e.code})
        if errors:
            with db:db.execute('INSERT INTO review_import_failures(file_hash,codes,at) VALUES(?,?,?)',(file_hash,json.dumps(errors),now()))
            return {'imported':False,'changed_rows':0,'errors':errors,'all_business_changes_rolled_back':True}
        with db:
            for key,current,d,manifest in changes:
                review_change=any(current[k]!=d[k] for k in ['review_status','selected_variant','final_text'])
                contact_change=any(current[k]!=d[k] for k in ['send_status','sent_at','contact_result','staff_note','appointment_at','consumption_amount'])
                reviewed_by=d['operator'] if review_change else current['reviewed_by']
                selected=db.execute('SELECT local_text FROM message_drafts WHERE task_id=? AND generation=? AND variant=?',
                                    (key,current['current_generation'],d['selected_variant'])).fetchone()
                reviewed_message=d['final_text'] or (selected['local_text'] if selected else '')
                cursor=db.execute('UPDATE followup_tasks SET selected_variant=?,review_status=?,final_text=?,send_status=?,sent_at=?,contact_result=?,staff_note=?,appointment_at=?,consumption_amount=?,reviewed_by=?,row_version=row_version+1,updated_at=? WHERE task_id=? AND row_version=?',
                    (d['selected_variant'],d['review_status'],d['final_text'],d['send_status'],d['sent_at'],d['contact_result'],d['staff_note'],d['appointment_at'],d['consumption_amount'],reviewed_by,now(),key,current['row_version']))
                if cursor.rowcount!=1:raise IntakeError('CONCURRENT_REVIEW_CONFLICT')
                if review_change:db.execute('INSERT INTO review_records(task_id,previous_status,new_status,final_text,operator,workbook_id,at,variant,draft_generation) VALUES(?,?,?,?,?,?,?,?,?)',
                                           (key,current['review_status'],d['review_status'],reviewed_message,d['operator'],workbook_id,now(),d['selected_variant'],current['current_generation']))
                if contact_change:db.execute('INSERT INTO contact_records(task_id,send_status,sent_at,result,staff_note,appointment_at,consumption_amount,operator,workbook_id,at,reviewed_message) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
                                           (key,d['send_status'],d['sent_at'],d['contact_result'],d['staff_note'],d['appointment_at'],d['consumption_amount'],d['operator'],workbook_id,now(),reviewed_message))
                db.execute('UPDATE workbook_rows SET last_applied_version=? WHERE workbook_id=? AND task_id=?',(current['row_version']+1,workbook_id,key))
            db.execute('INSERT INTO review_imports VALUES(?,?,?,?)',(file_hash,workbook_id,len(changes),now()))
        return {'imported':True,'changed_rows':len(changes),'review_history_added':sum(any(c[k]!=d[k] for k in ['review_status','selected_variant','final_text']) for _,c,d,_ in changes),
                'contact_history_added':sum(any(c[k]!=d[k] for k in ['send_status','sent_at','contact_result','staff_note','appointment_at','consumption_amount']) for _,c,d,_ in changes),
                'automatic_messages_sent':0,'reviewed_file_preserved':True,'report_date':wb['report_date']}
    finally:book.close()
