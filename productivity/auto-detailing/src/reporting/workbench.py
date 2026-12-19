"""Fill the shipped spreadsheet template using the store's existing Python runtime.

The template is authored/visually checked with the spreadsheet artifact tools;
runtime data filling and review reading remain independent of Codex/ChatGPT.
"""
import hashlib
import io
import json
import math
import uuid
from copy import copy
from datetime import date,datetime
from decimal import Decimal
from pathlib import Path
from openpyxl import load_workbook
from openpyxl.styles import Alignment,Font,PatternFill,Protection
from openpyxl.formatting.rule import CellIsRule
from openpyxl.workbook.properties import CalcProperties
from ..common import now,write_once
from ..errors import IntakeError
from ..data_import.task_resolution import DATE_LABELS,RULE_VERSION

SHEETS=['待审核话术','已审核任务','回访执行记录','数据异常','每日统计']
APPROVED={'审核通过','修改后通过'}
LABELS={
 'SCHEDULE_DATE_MISSING':'缺少可用施工日期、名单日期或到期日',
 'NAME_RECLASSIFIED_BY_CONTENT':'已按客户称呼/项目关键词识别姓名，原值留存本地',
 'CARD_TYPE_RECOGNIZED_FROM_CONTENT':'已识别名称中的卡类型备注，不把卡名当姓名',
 'PROJECT_RECOVERED_FROM_OTHER_FIELD':'已从错位字段识别项目，原字段保留',
 'CUSTOMER_TITLE_RECOVERED_FROM_OTHER_FIELD':'已从错位字段识别客户称呼',
 'CUSTOMER_TITLE_ALIAS_MATCH':'相同手机号或车辆下的称呼别名匹配',
 'PLATE_RECOVERED_FROM_OTHER_FIELD':'已从错位字段识别车牌',
 'PHONE_RECOVERED_FROM_OTHER_FIELD':'已从错位字段识别手机号',
 'SEMANTIC_MULTIPLE_CUSTOMER_NAMES':'同一行出现多个不同客户称呼，待核对',
 'SEMANTIC_MULTIPLE_PLATES':'同一行出现不同车牌，待核对',
 'SEMANTIC_MULTIPLE_PHONES':'同一行出现不同手机号，待核对',
 'PLATE_OWNER_AMBIGUOUS':'同一规范车牌的历史记录指向不同客户，待核对',
 'OTHER_FIELD_PLATE_NOTE_DIFFERS':'按有效车牌列定位；姓名/备注中的其他车牌保留为提示，不合并车辆',
 'OTHER_FIELD_PHONE_NOTE_DIFFERS':'按有效手机号列定位；其他栏的号码备注保留，不改客户归属',
 'MEMBERSHIP_MULTI_VEHICLE_CUSTOMER_LEVEL':'会员记录有多辆车；期限提醒按客户定位，不推定某辆车完成施工',
 'MEMBERSHIP_VEHICLE_ASSOCIATION_PENDING':'客户可定位；部分车辆归属需核对，未自动改变归属',
 'DRAFT_POLICY_VERSION_CHANGED':'旧话术版本需重新生成，不能直接按新规则审核',
 'COMBINED_COMMON_CYCLE':'合写项目回访周期相同，按共同到期日',
 'COMBINED_LONGEST_CYCLE':'合写项目按最长已确认回访周期',
 'REFERENCE_DATE_INFERRED':'参考日由名单日期或到期日反推，不是真实施工记录',
 'SOURCE_DUE_WITH_UNCONFIRMED_PERIOD':'采用原名单明确到期日；周期资料未写，不反推施工日',
 'SOURCE_DUE_OVERRIDES_CALCULATED_DATE':'以原名单明确到期日为准，保留原施工日期',
 'SOURCE_CYCLE_DIFFERS_EFFECTIVE_CYCLE':'原名单周期与有效回访周期不同，已保留来源',
 'SOURCE_CYCLE_INVALID_DUE_USED':'原周期格式待核对，采用原名单明确到期日',
 'SERVICE_DATE_INVALID':'原施工日期格式待核对',
 'TASK_STAGE_RECLASSIFIED_FROM_DUE':'已按有效到期日调整任务阶段，保留原工作表来源',
 'CARD_WINDOW_MISMATCH_SOURCE_DUE_USED':'原表会员时间窗口不一致，按实际到期日展示',
 'CARD_DATE_ORDER_INVALID':'办卡日晚于到期日待核对，保留明确到期日',
 'DATE_FORMAT_INVALID':'日期格式错误，无法采用',
 'PROJECT_AMBIGUOUS_OR_UNMATCHED':'项目名称或档位未明确',
 'CARD_BUNDLE_LINK_UNAVAILABLE':'会员与项目或套装关联依据待核对',
 'UPCOMING_DATE_SEMANTICS_UNCONFIRMED':'将到期表“日期”的含义待确认',
 'IDENTITY_NAME_CONFLICT':'姓名与已识别客户字段冲突',
 'IDENTITY_FIELD_CONFLICT':'手机号与车牌指向不同客户',
 'PLATE_PHONE_OWNER_CONFLICT':'车牌与手机号所属关系冲突',
 'SAME_NAME_SEPARATE_IDENTITIES':'同名但强标识不同，需核对客户定位',
 'NAME_ONLY_WEAK_MATCH':'仅凭姓名匹配，请核对客户定位',
 'DUPLICATE_NAME_MANUAL_CHECK':'存在重名，不能自动认定客户',
 'BEFORE_DATA_QUALITY_BASELINE':'11月以前数据，仅作历史参考',
 'HISTORICAL_SERVICE_REFERENCE_ONLY':'施工记录早于11月，仅作历史参考',
 'FOLLOWUP_PERIOD_UNCONFIRMED':'回访周期未确认，不自动提醒',
 'DSH_KNOWLEDGE_CYCLE_CONFLICT':'上游周期与知识回访周期冲突',
 'TASK_WINDOW_MISMATCH':'施工日期与本表任务时间窗口不一致',
 'CARD_REPORTED_VALIDITY_NOT_365_DAYS':'办卡与到期跨度非365天，保留实际到期并待核对',
 'CARD_START_DATE_INVALID':'办卡日期格式待核对',
 'TODAY_REPORT_NOT_RECEIVED':'未收到指定日期的晨报',
}


def layout(root):return json.loads((Path(root)/'config/workbench_layout.json').read_text(encoding='utf-8'))
def canonical(value):
    if value is None:return ''
    if isinstance(value,datetime):return value.replace(tzinfo=None).isoformat(sep=' ',timespec='seconds')
    if isinstance(value,date):return value.isoformat()
    return str(value)
def immutable_hash(values,definition):
    keep={k:canonical(values.get(k)) for _,k,_ in definition['task_columns'] if k not in definition['editable_keys']}
    for key in ['service_date','due_date']:
        value=values.get(key)
        if isinstance(value,(datetime,date)):keep[key]=value.date().isoformat() if isinstance(value,datetime) else value.isoformat()
    return hashlib.sha256(json.dumps(keep,ensure_ascii=False,sort_keys=True).encode()).hexdigest()
def labels(codes):return '；'.join(LABELS.get(c,'待负责人核对：'+c) for c in sorted(set(codes)))
def excel_date(value):return date.fromisoformat(value) if value else None
def excel_time(value):return datetime.fromisoformat(value).replace(tzinfo=None) if value else None


def task_values(item,workbook_id):
    s=item['state'];p=item['payload'];c=item['context'];drafts=item['drafts']
    provider=next(iter(drafts.values()))['provider'] if drafts else '尚无可用草稿'
    risk=labels(item['codes'])
    if '模板' in provider:risk+=(('；' if risk else '')+'知识库模板，模型API尚未验证成功')
    if not drafts:risk+=(('；' if risk else '')+'草稿生成失败或待处理，不能审核通过')
    basis=c.get('date_basis');reference=c.get('reference_date') or c.get('service_date')
    reason=c['stage']+'；'+c['project_focus']+'；'+DATE_LABELS.get(basis,'日期来源待核对')
    if c.get('followup_days'):reason+=f'；回访周期{c["followup_days"]}天'
    if item.get('resolution',{}).get('combined'):reason+='（合写项目取共同或最长周期）'
    return {'short_id':s['short_id'],'task_type':item['candidate']['task_type'],
            'name':str(p.get('name') or ''),'plate':str(p.get('plate') or p.get('vehicle_plate_note') or ''),'phone':str(p.get('phone') or ''),
            'project_name':c['project_name'],'service_date':excel_date(reference),
            'due_date':excel_date(c.get('due_date') or c.get('expiry_date')),
            'reason':reason,
            'draft_default':drafts.get('默认',{}).get('local_text',''),'draft_short':drafts.get('简短',{}).get('local_text',''),
            'draft_friendly':drafts.get('亲切',{}).get('local_text',''),'provider':provider,'risk':risk,
            'selected_variant':s['selected_variant'],'review_status':s['review_status'],'final_text':s['final_text'],
            'operator':s['reviewed_by'],'send_status':s['send_status'],'sent_at':excel_time(s['sent_at']),
            'contact_result':s['contact_result'],'staff_note':s['staff_note'],'appointment_at':excel_time(s['appointment_at']),
            'consumption_amount':float(Decimal(s['consumption_amount'])) if s['consumption_amount'] is not None else None,
            'row_version':s['row_version'],'task_id':s['task_id'],'workbook_id':workbook_id}


def put(cell,value,formula=False):
    cell.value=value
    if isinstance(value,str) and not formula:cell.data_type='s'


def write_rows(sheet,rows,widths=None,editable_indices=()):
    for r,values in enumerate(rows,5):
        max_lines=1
        for col,value in enumerate(values,1):
            cell=sheet.cell(r,col)
            source=sheet.cell(5,col)
            if r!=5:cell._style=copy(source._style)
            put(cell,value)
            cell.font=Font(name='Microsoft YaHei',size=10,color='172B42')
            cell.alignment=Alignment(vertical='center',horizontal='left' if isinstance(value,str) else 'right',wrap_text=True)
            cell.protection=Protection(locked=col not in editable_indices)
            if col in editable_indices:cell.fill=PatternFill('solid',fgColor='FFF4CC')
            if isinstance(value,datetime):cell.number_format='yyyy-mm-dd hh:mm'
            elif isinstance(value,date):cell.number_format='yyyy-mm-dd'
            elif isinstance(value,str):cell.number_format='@'
            visible=not (sheet.title in SHEETS[:2] and col>24)
            if widths and visible and value is not None and not (isinstance(value,str) and value.startswith('=')):
                units=sum(2 if ord(ch)>255 else 1 for ch in str(value))
                max_lines=max(max_lines,math.ceil(units/max(8,widths[col-1]-3)))
        sheet.row_dimensions[r].height=min(240,max(30,15*max_lines+10))
    sheet.freeze_panes='F5' if sheet.title in SHEETS[:2] else 'A5'
    sheet.auto_filter.ref=f'A4:{sheet.cell(4,sheet.max_column).column_letter}{max(5,4+len(rows))}'
    sheet.protection.sheet=True
    sheet.protection.autoFilter=False
    sheet.protection.selectLockedCells=False
    sheet.protection.selectUnlockedCells=False


def state_fingerprint(snapshot):
    value={'source':snapshot['source']['sha256'] if snapshot['source'] else None,'day':snapshot['day'],
           'knowledge':snapshot['knowledge'].fingerprint,'rule_version':RULE_VERSION,
           'contexts':[t['context'] for t in snapshot['tasks']],
           'tasks':[(t['state']['task_id'],t['state']['row_version'],t['state']['current_generation']) for t in snapshot['tasks']],
           'anomalies':[(a['sheet'],a['row_number'],a['codes']) for a in snapshot['anomalies']]}
    return hashlib.sha256(json.dumps(value,ensure_ascii=False,sort_keys=True).encode()).hexdigest()


def export_workbench(db,root,snapshot):
    root=Path(root);definition=layout(root)
    fingerprint=hashlib.sha256((state_fingerprint(snapshot)+hashlib.sha256((root/'config/review_workbench_template.xlsx').read_bytes()).hexdigest()+
                              hashlib.sha256((root/'config/workbench_layout.json').read_bytes()).hexdigest()+'layout-v3').encode()).hexdigest()
    old=db.execute('SELECT * FROM workbooks WHERE report_date=? AND state_fingerprint=? ORDER BY exported_at DESC',
                   (snapshot['day'],fingerprint)).fetchall()
    for item in old:
        p=root/item['relative_path']
        if p.exists() and hashlib.sha256(p.read_bytes()).hexdigest()==item['file_hash']:
            return {'workbook':str(p),'reused_existing_file':True,'workbook_id':item['workbook_id']}
    workbook_id=str(uuid.uuid4())
    book=load_workbook(root/'config/review_workbench_template.xlsx')
    if book.sheetnames!=SHEETS:raise IntakeError('WORKBENCH_TEMPLATE_INVALID')
    book.calculation=CalcProperties(calcId=191029,fullCalcOnLoad=True,forceFullCalc=True,calcMode='auto')
    for s in book:
        put(s['A2'],snapshot['day']);put(s['B2'],workbook_id)
        put(s['C2'],snapshot['source']['sha256'] if snapshot['source'] else '')
        put(s['D2'],'AutoDetailingAI/workbench/v1');s.row_dimensions[2].hidden=True
        for cell in s[4]:cell.alignment=Alignment(horizontal='center',vertical='center',wrap_text=True)
    for name in SHEETS[:2]:
        for col,(label,_,_) in enumerate(definition['task_columns'],1):put(book[name].cell(4,col),label)
    for col,label in enumerate(definition['anomaly_columns'],1):put(book[SHEETS[3]].cell(4,col),label)
    values={t['state']['task_id']:task_values(t,workbook_id) for t in snapshot['tasks']}
    grouped={name:[] for name in SHEETS[:2]}
    for t in snapshot['tasks']:
        state=t['state']
        pending=state['review_status'] in ['待审核','退回重新生成'] and state['send_status']!='已人工发送'
        grouped[SHEETS[0] if pending else SHEETS[1]].append(values[state['task_id']])
    for name in SHEETS[:2]:
        sheet=book[name]
        rows=[[v.get(key) for _,key,_ in definition['task_columns']] for v in grouped[name]]
        widths=[x[2] for x in definition['task_columns']]
        edit=[i+1 for i,(_,key,_) in enumerate(definition['task_columns']) if key in definition['editable_keys']]
        write_rows(sheet,rows,widths,edit)
        for col in ['Y','Z','AA']:sheet.column_dimensions[col].hidden=True
        sheet.conditional_formatting.add(f'P5:P{max(5,len(rows)+4)}',CellIsRule(operator='equal',formula=['"退回重新生成"'],fill=PatternFill('solid',fgColor='FCE4D6')))
        sheet.conditional_formatting.add(f'S5:S{max(5,len(rows)+4)}',CellIsRule(operator='equal',formula=['"发送失败"'],fill=PatternFill('solid',fgColor='FCE4D6')))
    history=[]
    for t in snapshot['tasks']:
        v=values[t['state']['task_id']]
        for c in db.execute('SELECT * FROM contact_records WHERE task_id=? ORDER BY contact_id',(t['state']['task_id'],)):
            history.append([excel_time(c['at']),v['short_id'],v['name'],v['plate'],v['project_name'],c['operator'],c['send_status'],
                            excel_time(c['sent_at']),c['result'],excel_time(c['appointment_at']),
                            float(Decimal(c['consumption_amount'])) if c['consumption_amount'] is not None else None,c['staff_note']])
    write_rows(book[SHEETS[2]],history,[24,22,14,14,34,16,18,24,18,24,22,50])
    anomaly_rows=[]
    for a in snapshot['anomalies']:
        p=a['payload']
        anomaly_rows.append([a['sheet'],a['row_number'],str(p.get('name') or ''),str(p.get('plate') or ''),str(p.get('phone') or ''),
                             str(p.get('project') or ('金卡会员' if a['sheet'].startswith('金卡') else '')),
                             p.get('service_date'),p.get('due_date') or p.get('card_expiry') or p.get('unconfirmed_date'),labels(a['codes']),a['action']])
    # Nonblocking provenance/identity cautions stay on the task itself. A valid
    # due-only task must not reappear here merely because its date was inferred.
    write_rows(book[SHEETS[3]],anomaly_rows,[22,16,14,14,16,34,18,24,62,68])
    counts={n:len(grouped[n]) for n in SHEETS[:2]}
    def count(column,value):
        return '+'.join(f'COUNTIFS(\'{n}\'!${column}$5:${column}${max(5,4+counts[n])},"{value}")' for n in SHEETS[:2])
    statistics=[['源数据行数',snapshot['input_rows'] if snapshot['input_rows'] is not None else '未收到','指定日期的有效晨报；不以历史文件代替'],
                ['具备话术条件的任务',len(snapshot['tasks']),'证据明确的候选，仍需人工审核'],
                ['暂缓的源数据行',len(snapshot['anomalies']),'仅保留项目不明、身份冲突、无可用日期等阻断问题；推算来源见任务'],
                ['待审核任务','='+count('P','待审核'),'表内编辑计数；数据库以同步审核结果为准'],
                ['审核通过任务','='+count('P','审核通过')+'+'+count('P','修改后通过'),'审核通过不代表发送'],
                ['已人工发送','='+count('S','已人工发送'),'仅记录员工填写的人工发送状态，程序不发送'],
                ['已预约','='+count('U','已预约'),'员工登记结果，不代表回访带来的因果增量'],
                ['已完成消费','='+count('U','已完成消费'),'员工登记，不能代替SCRM经营账目'],
                ['回访登记消费金额',None,'只汇总明确填写的金额，不把缺失金额当0'],
                ['模型API状态','已使用AI API' if any('AI API'==v['provider'] for v in values.values()) else '未验证成功；当前为知识库模板或待处理','模板不会计为AI接口成功']]
    amount_ranges=','.join(f"'{n}'!$X$5:$X${max(5,4+counts[n])}" for n in SHEETS[:2])
    statistics[8][1]=f'=IF(COUNT({amount_ranges})=0,"未登记",SUM({amount_ranges}))'
    write_rows(book[SHEETS[4]],statistics,[30,22,72])
    for row,values_row in enumerate(statistics,5):
        if isinstance(values_row[1],str) and values_row[1].startswith('='):
            cell=book[SHEETS[4]].cell(row,2);put(cell,values_row[1],formula=True)
            cell.alignment=Alignment(horizontal='right',vertical='center',wrap_text=True)
    target=root/'data/output'/f'AI回访审核工作台_{snapshot["day"]}.xlsx'
    target.parent.mkdir(parents=True,exist_ok=True);version=1
    while target.exists():
        version+=1;target=root/'data/output'/f'AI回访审核工作台_{snapshot["day"]}_v{version}.xlsx'
    buffer=io.BytesIO();book.save(buffer);book.close();data=buffer.getvalue()
    write_once(target,data)
    with db:
        db.execute('INSERT INTO workbooks VALUES(?,?,?,?,?,?,?)',
                   (workbook_id,snapshot['day'],snapshot['source']['sha256'] if snapshot['source'] else None,
                    str(target.relative_to(root)),hashlib.sha256(data).hexdigest(),fingerprint,now()))
        for key,value in values.items():
            version=value['row_version']
            db.execute('INSERT INTO workbook_rows VALUES(?,?,?,?,?,?)',
                       (workbook_id,key,version,version,immutable_hash(value,definition),json.dumps(value,ensure_ascii=False,default=canonical)))
    (root/'data/output/latest_workbench.json').write_text(json.dumps({'report_date':snapshot['day'],'workbook':str(target.relative_to(root))},ensure_ascii=False,indent=2),encoding='utf-8')
    return {'workbook':str(target),'workbook_id':workbook_id,'reused_existing_file':False,
            'eligible_tasks':len(snapshot['tasks']),'held_source_rows':len(snapshot['anomalies'])}
