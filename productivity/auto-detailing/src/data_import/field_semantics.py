"""Interpret mislabeled fields locally; original payloads are kept unchanged."""
import re
import unicodedata
from ..project_matching.customers import normal_phone,normal_plate
from ..project_matching.name_semantics import analyze_name,CARD_WORDS,compact

PLATE=re.compile(r'[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-Z0-9]{5,6}',re.I)
MOBILE=re.compile(r'(?<!\d)(?:\+?86[- ]?)?1[3-9]\d{9}(?!\d)')


def interpret_fields(payload,sheet,catalog,bundle_names=()):
    effective=dict(payload);codes=[];blocking=[];evidence=[]
    labels={unicodedata.normalize('NFKC',name):p['project_id'] for p in catalog for name in [p['name']]+p.get('aliases',[])}
    labels.update({unicodedata.normalize('NFKC',name):'bundle:'+name for name in bundle_names})
    parsed={key:analyze_name(payload.get(key),labels) for key in ['name','project','card_type','plate','phone']}
    title_names=list(dict.fromkeys(n for p in parsed.values() for n in p.titles))
    if len(title_names)>1:
        blocking.append('SEMANTIC_MULTIPLE_CUSTOMER_NAMES')
    name=title_names[0] if len(title_names)==1 else parsed['name'].name if not title_names else None
    # Header values that are clearly phone/plate values are not human names.
    if name and (PLATE.fullmatch(compact(name).upper()) or MOBILE.fullmatch(compact(name))):name=None
    if (name or '')!=compact(payload.get('name')):
        codes.append('NAME_RECLASSIFIED_BY_CONTENT');evidence.append({'field':'name','basis':'honorific_or_product_keyword'})
    effective['name']=name
    cards=list(dict.fromkeys(c for p in parsed.values() for c in p.card_types))
    explicit_cards=parsed['card_type'].card_types
    choices=explicit_cards or cards
    # “年卡” alone is never promoted to a gold card or a named bundle.
    if '金卡' in choices and '银卡' not in choices:card='金卡'
    elif '银卡' in choices and '金卡' not in choices:card='银卡'
    elif '洗车年卡' in choices:card='洗车年卡'
    elif '年卡' in choices:card='年卡'
    elif choices:card='会员卡'
    else:card='金卡' if sheet.startswith('金卡') else None
    effective['card_type']=card
    if cards:
        codes.append('CARD_TYPE_RECOGNIZED_FROM_CONTENT')
        evidence.append({'field':'card_type','basis':'approved_card_keywords','values':cards})
    raw_project=str(payload.get('project') or '').strip()
    cleaned_project=raw_project
    for title in title_names:cleaned_project=cleaned_project.replace(title,' ')
    for word in CARD_WORDS:cleaned_project=cleaned_project.replace(word,' ')
    cleaned_project=MOBILE.sub(' ',cleaned_project)
    cleaned_project=PLATE.sub(' ',unicodedata.normalize('NFKC',cleaned_project))
    cleaned_project=cleaned_project.strip(' ,，、;；()（）[]【】|/＋+')
    recovered=[]
    for key in ['name','plate','phone','card_type']:
        value=str(payload.get(key) or '')
        for label in sorted(labels,key=len,reverse=True):
            if label and label in value:
                project_id=labels[label]
                if project_id not in [x[0] for x in recovered]:recovered.append((project_id,label))
    if cleaned_project:
        effective['project']=cleaned_project
    elif recovered:
        effective['project']='、'.join(x[1] for x in recovered);codes.append('PROJECT_RECOVERED_FROM_OTHER_FIELD')
    else:
        effective['project']=card if card and (raw_project or cards or sheet.startswith('金卡')) else None
    if title_names and any(parsed[k].titles for k in ['project','plate','phone','card_type']):
        codes.append('CUSTOMER_TITLE_RECOVERED_FROM_OTHER_FIELD')
    multi_plates=[]
    for field,pattern,normalizer in [('plate',PLATE,normal_plate),('phone',MOBILE,normal_phone)]:
        candidates=[];dedicated=[]
        original=payload.get(field)
        original_text=unicodedata.normalize('NFKC',str(original or ''))
        if field=='plate':original_text=re.sub(r'[\s·•.\-]','',original_text)
        dedicated=[normalizer(m.group()) for m in pattern.finditer(original_text)]
        if original and not pattern.search(original_text) and not parsed[field].is_product and not parsed[field].titles:
            normalized=normalizer(original)
            if normalized and not (field=='plate' and MOBILE.fullmatch(compact(original))):dedicated.append(normalized)
        for key in ['name','project','plate','phone','card_type']:
            value=unicodedata.normalize('NFKC',str(payload.get(key) or ''))
            if field=='plate':value=re.sub(r'[\s·•.\-]','',value).upper()
            candidates.extend(normalizer(m.group()) for m in pattern.finditer(value))
        candidates=list(dict.fromkeys(x for x in candidates if x))
        dedicated=list(dict.fromkeys(x for x in dedicated if x))
        if dedicated:
            if any(x not in dedicated for x in candidates):codes.append('OTHER_FIELD_'+field.upper()+'_NOTE_DIFFERS')
            # A valid dedicated plate/phone wins over an embedded old number in
            # the name/remark column. The note is preserved; it never transfers
            # ownership or silently replaces the dedicated identity evidence.
            candidates=dedicated
        if len(candidates)>1:
            blocking.append('SEMANTIC_MULTIPLE_'+field.upper()+'S')
            if field=='plate':multi_plates=candidates
        effective[field]=candidates[0] if len(candidates)==1 else None
        if effective[field] and effective[field]!=normalizer(original):codes.append(field.upper()+'_RECOVERED_FROM_OTHER_FIELD')
    project_value=effective.get('project')
    is_membership=bool(card and (sheet.startswith('金卡') or project_value in CARD_WORDS or project_value in [None,'']))
    if is_membership and multi_plates and (effective.get('phone') or effective.get('name')):
        blocking=[c for c in blocking if c!='SEMANTIC_MULTIPLE_PLATES']
        codes.append('MEMBERSHIP_MULTI_VEHICLE_CUSTOMER_LEVEL')
        effective['vehicle_plate_candidates']=multi_plates
        effective['vehicle_plate_note']='、'.join(multi_plates)
        # Card expiry belongs to a customer/card, not to a presumed single car.
        # Never concatenate multiple cars into one vehicle or invent services.
        effective['plate']=None
    return {'effective_payload':effective,'codes':sorted(set(codes)),'blocking_codes':sorted(set(blocking)),
            'evidence':evidence,'is_membership':is_membership}
