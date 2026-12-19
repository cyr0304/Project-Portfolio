"""Deterministic local classification of owner-approved name/card keywords."""
import re
import unicodedata
from dataclasses import dataclass

CARD_WORDS=('洗车年卡','年卡','金卡','银卡','会员卡')
TITLE_PATTERN=re.compile(r'[\u3400-\u9fffA-Za-z]{1,8}?(?:先生|女士)|[\u3400-\u9fffA-Za-z]{1,6}?总')
TITLE_END=re.compile(r'(先生|女士|总)$')


def compact(value):
    return re.sub(r'\s+','',unicodedata.normalize('NFKC',str(value or '')))


@dataclass
class NameParts:
    name: str|None
    titles: list[str]
    card_types: list[str]
    is_product: bool


def analyze_name(value,project_labels=()):
    text=unicodedata.normalize('NFKC',str(value or '')).strip()
    working=text
    working=re.sub(r'(?:客户姓名|客户|车主|姓名|称呼)\s*[:：]?',' ',working)
    product=False
    for label in sorted(set(project_labels),key=len,reverse=True):
        label=unicodedata.normalize('NFKC',label)
        if label and label in working:working=working.replace(label,' ');product=True
    cards=[]
    for word in CARD_WORDS:
        if word in working:
            cards.append(word);working=working.replace(word,' ');product=True
    working=re.sub(r'(?:\+?86[- ]?)?1[3-9]\d{9}',' ',working)
    working=re.sub(r'[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Za-z][A-Za-z0-9]{5,6}',' ',working)
    titles=list(dict.fromkeys(compact(m.group()) for m in TITLE_PATTERN.finditer(working)
                 if not any(w in m.group() for w in ['项目','合计','总计','施工','客户','车主','姓名'])))
    if len(titles)==1:return NameParts(titles[0],titles,cards,product)
    if len(titles)>1:return NameParts(None,titles,cards,product)
    if re.search(r'[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Za-z][A-Za-z0-9]{5,6}',text) or re.search(r'(?:\+?86[- ]?)?1[3-9]\d{9}',text):
        return NameParts(None,[],cards,product)
    if product:
        # A card description such as “两年卡” must not become a person named “两”.
        # Only a clearly separate, nonproduct segment can remain a plain name.
        segments=[s for s in re.split(r'[\s,，、;；()（）\[\]【】|/]+',text) if s]
        choices=[s for s in segments if not any(w in s for w in CARD_WORDS) and
                 not any(label and label in s for label in project_labels) and
                 re.fullmatch(r'[\u3400-\u9fffA-Za-z·]{2,16}',s)]
        return NameParts(compact(choices[0]) if len(choices)==1 else None,[],cards,True)
    plain=compact(text)
    if plain and (re.fullmatch(r'[\d+\s().-]+',text) or re.fullmatch(r'[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Za-z][A-Za-z0-9]{5,6}',plain)):
        plain=''
    return NameParts(plain or None,[],cards,False)


def compatible_names(a,b):
    a,b=compact(a),compact(b)
    if a==b:return True
    ta,tb=TITLE_END.search(a),TITLE_END.search(b)
    ca,cb=TITLE_END.sub('',a),TITLE_END.sub('',b)
    if ca==cb and (ta or tb):return True
    # With the same strong phone/vehicle evidence, “张总” can be an address for
    # “张三”. Different surnames still conflict; aliases never merge customers.
    return bool((ta and 1<=len(ca)<=2 and cb.startswith(ca)) or
                (tb and 1<=len(cb)<=2 and ca.startswith(cb)))
