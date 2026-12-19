import re
import unicodedata
import uuid
from dataclasses import dataclass
from .name_semantics import analyze_name,compatible_names
from ..common import now


def normal_plate(value):
    text=unicodedata.normalize('NFKC',str(value or '')).upper()
    text=re.sub(r'[\s·•.\-]','',text)
    matches=list(dict.fromkeys(re.findall(r'[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-Z0-9]{5,6}',text)))
    return matches[0] if len(matches)==1 else text


def normal_phone(value):
    if value is None: return ''
    if isinstance(value,float) and value.is_integer(): value=int(value)
    text=unicodedata.normalize('NFKC',str(value)).strip()
    if re.search(r'[A-Za-z*]',text): return ''
    number=re.sub(r'\D','',text)
    if number.startswith('0086') and len(number)==15: number=number[4:]
    elif number.startswith('86') and len(number)==13: number=number[2:]
    return number if 7<=len(number)<=15 else ''


def normal_name(value):
    return re.sub(r'\s+','',unicodedata.normalize('NFKC',str(value or '')))


@dataclass
class Match:
    customer_id: str | None
    vehicle_id: str | None
    warnings: list[str]


class CustomerMatcher:
    def __init__(self,db,project_labels=()):
        self.db=db;self.project_labels=project_labels;self.plate_owner_conflicts=set()
        db.execute('''CREATE TABLE IF NOT EXISTS customer_name_aliases(
            local_customer_id TEXT NOT NULL REFERENCES customers,alias_name TEXT NOT NULL,
            PRIMARY KEY(local_customer_id,alias_name))''')
        db.execute('''CREATE TABLE IF NOT EXISTS customer_name_changes(
            change_id INTEGER PRIMARY KEY AUTOINCREMENT,local_customer_id TEXT NOT NULL,
            previous_name TEXT,new_name TEXT,reason TEXT NOT NULL,at TEXT NOT NULL)''')
        db.execute('''CREATE TABLE IF NOT EXISTS vehicle_plate_aliases(
            plate_alias TEXT PRIMARY KEY,local_vehicle_id TEXT NOT NULL REFERENCES vehicles)''')
        db.execute('''CREATE TABLE IF NOT EXISTS vehicle_identity_aliases(
            alias_vehicle_id TEXT PRIMARY KEY REFERENCES vehicles,
            canonical_vehicle_id TEXT NOT NULL REFERENCES vehicles)''')

    def alias(self,cid,name):
        if name:self.db.execute('INSERT OR IGNORE INTO customer_name_aliases VALUES(?,?)',(cid,normal_name(name)))

    def reclassify_registered_names(self):
        """Repair only local mislabeled names, with a private audit history."""
        for row in self.db.execute('SELECT local_customer_id,name FROM customers').fetchall():
            parsed=analyze_name(row['name'],self.project_labels)
            corrected=parsed.name
            if corrected!=row['name']:
                self.db.execute('INSERT INTO customer_name_changes(local_customer_id,previous_name,new_name,reason,at) VALUES(?,?,?,?,?)',
                                (row['local_customer_id'],row['name'],corrected,'OWNER_CONFIRMED_FIELD_SEMANTICS',now()))
                self.db.execute('UPDATE customers SET name=? WHERE local_customer_id=?',(corrected,row['local_customer_id']))
            self.alias(row['local_customer_id'],corrected)
        groups={}
        for v in self.db.execute('SELECT * FROM vehicles ORDER BY rowid'):
            groups.setdefault(normal_plate(v['plate']),[]).append(v)
        for canonical,vehicles in groups.items():
            if len({v['local_customer_id'] for v in vehicles})>1:
                self.plate_owner_conflicts.add(canonical);continue
            # Same owner + same complete plate is a formatting alias. Preserve
            # all old IDs/records and route future imports to the earliest ID.
            chosen=vehicles[0]['local_vehicle_id']
            for v in vehicles:
                self.db.execute('INSERT OR REPLACE INTO vehicle_identity_aliases VALUES(?,?)',(v['local_vehicle_id'],chosen))
                self.db.execute('INSERT OR REPLACE INTO vehicle_plate_aliases VALUES(?,?)',(v['plate'],chosen))
            self.db.execute('INSERT OR REPLACE INTO vehicle_plate_aliases VALUES(?,?)',(canonical,chosen))

    def vehicle_ids(self,vid):
        if not vid:return []
        found=self.db.execute('SELECT alias_vehicle_id FROM vehicle_identity_aliases WHERE canonical_vehicle_id=?',(vid,)).fetchall()
        return list(dict.fromkeys([vid]+[r[0] for r in found]))

    def by_name(self,name,include_titles=False):
        rows=self.db.execute('''SELECT DISTINCT c.* FROM customers c LEFT JOIN customer_name_aliases a
            ON a.local_customer_id=c.local_customer_id WHERE c.name=? OR a.alias_name=?''',(name,name)).fetchall()
        if rows or not include_titles:return rows
        # A name-only address still needs a unique match; never merge multiple
        # people who happen to share a surname or title.
        return [r for r in self.db.execute('SELECT * FROM customers WHERE name IS NOT NULL') if compatible_names(name,r['name'])]

    def resolve(self,plate=None,phone=None,name=None):
        parsed=analyze_name(name,self.project_labels)
        plate,phone,name=normal_plate(plate),normal_phone(phone),normal_name(parsed.name)
        if len(parsed.titles)>1:return Match(None,None,['SEMANTIC_MULTIPLE_CUSTOMER_NAMES'])
        if not any([plate,phone,name]): return Match(None,None,['CUSTOMER_IDENTIFIER_MISSING'])
        if plate in self.plate_owner_conflicts:return Match(None,None,['PLATE_OWNER_AMBIGUOUS'])
        vehicle=self.db.execute('SELECT v.* FROM vehicles v JOIN vehicle_plate_aliases a ON a.local_vehicle_id=v.local_vehicle_id WHERE a.plate_alias=?',(plate,)).fetchone() if plate else None
        if not vehicle and plate:vehicle=self.db.execute('SELECT * FROM vehicles WHERE plate=?',(plate,)).fetchone()
        by_phone=self.db.execute('SELECT * FROM customers WHERE phone=?',(phone,)).fetchall() if phone else []
        if len(by_phone)>1: return Match(None,None,['PHONE_CONFLICT'])
        owners=set()
        if vehicle: owners.add(vehicle['local_customer_id'])
        if by_phone: owners.add(by_phone[0]['local_customer_id'])
        if len(owners)>1: return Match(None,None,['IDENTITY_FIELD_CONFLICT'])
        warnings=[]
        if owners:
            cid=next(iter(owners))
            existing=self.db.execute('SELECT * FROM customers WHERE local_customer_id=?',(cid,)).fetchone()
            if phone and existing['phone'] and existing['phone']!=phone:
                return Match(None,None,['PLATE_PHONE_OWNER_CONFLICT'])
            if name and existing['name'] and existing['name']!=name:
                if not compatible_names(name,existing['name']):return Match(None,None,['IDENTITY_NAME_CONFLICT'])
                warnings.append('CUSTOMER_TITLE_ALIAS_MATCH')
            self.alias(cid,existing['name']);self.alias(cid,name)
            # Enrich only a non-conflicting matched local record; never SCRM.
            self.db.execute('UPDATE customers SET name=COALESCE(NULLIF(name,\'\'),?), phone=COALESCE(NULLIF(phone,\'\'),?) WHERE local_customer_id=?',
                            (name or None,phone or None,cid))
        else:
            named=self.by_name(name,include_titles=not plate and not phone) if name else []
            if not plate and not phone:
                if len(named)>1: return Match(None,None,['DUPLICATE_NAME_MANUAL_CHECK'])
                if named:
                    cid=named[0]['local_customer_id']
                    self.alias(cid,name)
                    return Match(cid,None,['NAME_ONLY_WEAK_MATCH'])
            # A new strong identifier never merges solely on an identical name.
            if named: warnings.append('SAME_NAME_SEPARATE_IDENTITIES')
            cid=str(uuid.uuid4())
            self.db.execute('INSERT INTO customers VALUES(?,?,?,?)',
                            (cid,name or None,phone or None,'phone' if phone else 'plate' if plate else 'name_only'))
            self.alias(cid,name)
        vid=vehicle['local_vehicle_id'] if vehicle else None
        if plate and not vehicle:
            vid=str(uuid.uuid4())
            self.db.execute('INSERT INTO vehicles VALUES(?,?,?)',(vid,cid,plate))
            self.db.execute('INSERT OR IGNORE INTO vehicle_plate_aliases VALUES(?,?)',(plate,vid))
            self.db.execute('INSERT OR IGNORE INTO vehicle_identity_aliases VALUES(?,?)',(vid,vid))
        if not phone and not plate: warnings.append('NAME_ONLY_WEAK_MATCH')
        return Match(cid,vid,warnings)
