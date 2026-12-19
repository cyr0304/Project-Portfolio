import json
import re
from datetime import date
from ..errors import IntakeError
from .knowledge import PLACEHOLDER,STAGES

ALLOWED_CONTEXT={'project_name','project_category','project_focus','project_question','stage','service_date','due_date','expiry_date','followup_days','date_basis','reference_date','project_care_tip','communication_style'}
INFORMAL_ADDRESS=re.compile(r'哥\s*[/／]\s*姐|大哥|大姐|老哥|老姐|哥哥|姐姐|\[称呼\]\s*[哥姐]|(?:^|[，,。！!\s])[哥姐](?=您好|你好|[，,。！!\s]|$)|[\u3400-\u9fffA-Za-z]{1,8}[哥姐](?=您好|你好|[，,。！!\s]|$)')
PII_PATTERNS=[r'(?<!\d)(?:\+?86[- ]?)?1[3-9]\d{9}(?!\d)',r'[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-Z0-9]{5,6}',r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}']
BANNED=['建议','保证','绝对','永久','永葆','无风险','无任何伤害','百分之百','100%','免费','赠送','赠品','送您','送你','返现','优惠','折扣','免单','质保','保修','必须到店','不做就','会自燃','已给您发','已经给您发','已为您预约','已经给您安排','已经为您安排','预约已确认','已安排好']


def validate_context(c):
    if set(c)!=ALLOWED_CONTEXT or c.get('stage') not in STAGES:raise IntakeError('MODEL_CONTEXT_NOT_WHITELISTED')
    if c['stage'] in ['正常周期提醒','提前到期提醒','已逾期提醒']:
        inferred=c.get('date_basis') in ['explicit_due','list_date','report_date','overdue_offset','combined_reference']
        if c.get('followup_days') is None and not (inferred and c.get('due_date')):raise IntakeError('MODEL_FOLLOWUP_PERIOD_UNCONFIRMED')
        if not c.get('service_date') and not (inferred and c.get('due_date')):raise IntakeError('MODEL_COMPLETED_SERVICE_DATE_MISSING')
        if inferred and c.get('followup_days') is not None and not c.get('reference_date'):raise IntakeError('MODEL_REFERENCE_DATE_MISSING')
    if c['stage'] in ['提前到期提醒','套装即将到期'] and not c.get('due_date'):raise IntakeError('MODEL_DUE_DATE_MISSING')
    if c['stage'] in ['金卡即将到期','金卡已经过期','会员卡即将到期','会员卡已经过期'] and not c.get('expiry_date'):raise IntakeError('MODEL_MEMBERSHIP_EXPIRY_MISSING')
    for key,value in c.items():
        if key.endswith('_date') and value is not None:
            try:date.fromisoformat(value)
            except (TypeError,ValueError):raise IntakeError('MODEL_CONTEXT_DATE_INVALID') from None
        elif key=='followup_days':
            if value is not None and (type(value) is not int or not 1<=value<=3660):raise IntakeError('MODEL_CONTEXT_PERIOD_INVALID')
        elif value is not None and (not isinstance(value,str) or len(value)>({'project_name':800,'project_focus':800,'project_question':360,'project_care_tip':500,'communication_style':1200}.get(key,160))):
            raise IntakeError('MODEL_CONTEXT_FIELD_INVALID')
    text=json.dumps(c,ensure_ascii=False)
    if any(re.search(p,text,re.I) for p in PII_PATTERNS):raise IntakeError('MODEL_CONTEXT_CONTAINS_IDENTIFIER')
    return c


def validate_generated_message(text,c,require_placeholder=True):
    errors=[]
    if not isinstance(text,str) or not 8<=len(text)<=800:return ['MESSAGE_LENGTH_INVALID']
    if require_placeholder and text.count(PLACEHOLDER)!=1:errors.append('SALUTATION_PLACEHOLDER_INVALID')
    if INFORMAL_ADDRESS.search(text):errors.append('INFORMAL_CUSTOMER_ADDRESS_FORBIDDEN')
    if any(re.search(p,text,re.I) for p in PII_PATTERNS):errors.append('MESSAGE_CONTAINS_IDENTIFIER')
    if any(word in text for word in BANNED) or re.search(r'\d+(?:\.\d+)?\s*(?:元|折|块钱)|[零一二三四五六七八九十百千万两]+(?:元|折|块钱)|[￥¥$]|https?://',text,re.I):
        errors.append('UNSUPPORTED_COMMITMENT_OR_BANNED_LANGUAGE')
    if any(x not in [c.get('due_date'),c.get('expiry_date'),c.get('service_date')] for x in re.findall(r'\d{4}-\d{2}-\d{2}',text)):
        errors.append('MESSAGE_INVENTED_DATE')
    # Numbers other than the project name and known dates/period must not appear.
    rest=text.replace(c['project_name'],'')
    # A combined project's single component or source-supported “2号/3号” is
    # still a project label, not an invented numerical promise.
    for component in c['project_name'].split('、'):rest=rest.replace(component,'')
    for label in set(re.findall(r'\d+号',c['project_name'])):rest=rest.replace(label,'')
    for key in ['due_date','expiry_date','service_date']:
        if c.get(key):rest=rest.replace(c[key],'')
    if c.get('followup_days') is not None:rest=rest.replace(str(c['followup_days'])+'天','')
    if re.search(r'\d',rest):errors.append('MESSAGE_UNSUPPORTED_NUMBER')
    if '资料未写' in text:errors.append('MESSAGE_NEEDS_BUSINESS_CONFIRMATION')
    if c.get('date_basis') in ['explicit_due','list_date','report_date','overdue_offset','combined_reference']:
        if c.get('reference_date') and c['reference_date'] in text and c['reference_date']!=c.get('service_date'):
            errors.append('INFERRED_DATE_MUST_NOT_BE_CUSTOMER_FACT')
        if not c.get('service_date') and re.search(r'上次.*(?:施工|完工|做过|完成)|您.*(?:已做过|已施工|已完成|之前做过|之前做完)|之前.*(?:做过|做完|施工)',text):
            errors.append('INFERRED_SERVICE_MUST_NOT_BE_CUSTOMER_FACT')
    return sorted(set(errors))


def local_salutation(text,name):
    # A local-only replacement. Do not infer gender or invent an address.
    name=re.sub(r'\s+','',str(name or ''))
    # The database keeps the source nickname; only the outward address changes.
    stripped=re.sub(r'(?:大哥|大姐|老哥|老姐|哥哥|姐姐|哥|姐)$','',name)
    if stripped!=name:name=stripped if len(stripped)>=2 else ''
    if len(name)>16 or any(re.search(p,name,re.I) for p in PII_PATTERNS):name=''
    return text.replace(PLACEHOLDER,name)
