"""Validate bytes before openpyxl reads them. Never save or recalculate a source."""
import io
import posixpath
import re
import zipfile
import xml.etree.ElementTree as ET
from datetime import date, datetime
from pathlib import Path, PurePosixPath
from ..common import CHINA
from ..errors import IntakeError
from ..email_ingestion.config import EXPECTED_SHEETS

MAX_FILE = 25 * 1024 * 1024
MAX_EXPANDED = 128 * 1024 * 1024


def inspect_bytes(data):
    if len(data) > MAX_FILE: raise IntakeError('ATTACHMENT_TOO_LARGE')
    if not data.startswith(b'PK\x03\x04'): raise IntakeError('NOT_AN_XLSX_ZIP')
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            entries=z.infolist(); names=[x.filename for x in entries]
            if len(entries)>2000 or len(names)!=len(set(names)): raise IntakeError('XLSX_ZIP_LIMIT_OR_DUPLICATE')
            if sum(x.file_size for x in entries)>MAX_EXPANDED: raise IntakeError('XLSX_EXPANDED_SIZE_LIMIT')
            for x in entries:
                p=PurePosixPath(x.filename)
                if p.is_absolute() or '..' in p.parts or '\\' in x.filename or ':' in x.filename:
                    raise IntakeError('XLSX_UNSAFE_ZIP_PATH')
                if x.flag_bits & 1: raise IntakeError('XLSX_ENCRYPTED_ZIP_UNSUPPORTED')
                if x.file_size>MAX_EXPANDED or (x.file_size>1024*1024 and x.file_size>500*max(x.compress_size,1)):
                    raise IntakeError('XLSX_COMPRESSION_LIMIT')
                lowered=x.filename.lower()
                if any(t in lowered for t in ['vbaproject', 'externallinks/', 'embeddings/', 'xl/activex/', 'xl/macrosheets/']):
                    raise IntakeError('XLSX_ACTIVE_OR_EXTERNAL_CONTENT_FORBIDDEN')
                if lowered.endswith(('.xml','.rels')):
                    raw=z.read(x)
                    if b'<!DOCTYPE' in raw.upper() or b'<!ENTITY' in raw.upper(): raise IntakeError('XLSX_XML_DECLARATION_FORBIDDEN')
                    xml=ET.fromstring(raw)
                    if lowered.endswith('.rels') and any(e.get('TargetMode','').lower()=='external' for e in xml):
                        raise IntakeError('XLSX_EXTERNAL_RELATIONSHIP_FORBIDDEN')
            required={'[Content_Types].xml','xl/workbook.xml','xl/_rels/workbook.xml.rels','_rels/.rels'}
            if not required.issubset(names): raise IntakeError('XLSX_REQUIRED_PART_MISSING')
            ct=z.read('[Content_Types].xml')
            if b'macroEnabled' in ct or b'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml' not in ct:
                raise IntakeError('XLSX_CONTENT_TYPE_INVALID')
            if z.testzip() is not None: raise IntakeError('XLSX_CRC_INVALID')
    except IntakeError: raise
    except (zipfile.BadZipFile, ET.ParseError, OSError, KeyError, RuntimeError, ValueError):
        raise IntakeError('XLSX_CORRUPT') from None


def read_workbook(data):
    inspect_bytes(data)
    try:
        from openpyxl import load_workbook
    except ImportError: raise IntakeError('DEPENDENCY_OPENPYXL_MISSING') from None
    try:
        book=load_workbook(io.BytesIO(data),read_only=True,data_only=False,keep_links=False)
        try:
            if not set(EXPECTED_SHEETS).issubset(book.sheetnames): raise IntakeError('EXPECTED_WORKSHEETS_MISSING')
            result={}
            for name in EXPECTED_SHEETS:
                sheet=book[name]
                if sheet.max_row>100000 or sheet.max_column>128: raise IntakeError('XLSX_SHEET_DIMENSIONS_LIMIT')
                # All five sheets are read; no real customer rows leave local memory.
                rows=[]
                for row in sheet.iter_rows():
                    values=[c.value for c in row]
                    if any(v is not None for v in values): rows.append(values)
                    if len(rows)>100000: raise IntakeError('XLSX_ROW_LIMIT')
                if not rows: raise IntakeError('WORKSHEET_HEADER_MISSING')
                result[name]=rows
            return result
        finally: book.close()
    except IntakeError: raise
    except Exception: raise IntakeError('XLSX_WORKBOOK_READ_FAILED') from None


def report_date(filename, config=None):
    expression=config['filename_regex'] if config else r'回访晨报-(?P<report_date>\d{4}-\d{2}-\d{2})\.xlsx'
    m=re.fullmatch(expression,filename,re.I)
    if not m: raise IntakeError('REPORT_FILENAME_DATE_MISSING')
    try: return date.fromisoformat(m.group('report_date'))
    except ValueError: raise IntakeError('REPORT_FILENAME_DATE_INVALID') from None


def parse_date(value):
    if value is None or value=='': return None
    if isinstance(value, datetime): return value.date().isoformat()
    if isinstance(value, date): return value.isoformat()
    # Numeric values without an Excel date cell style are not silently treated as dates.
    if not isinstance(value,str): raise IntakeError('DATE_FORMAT_INVALID')
    text=value.strip()
    for fmt in ['%Y-%m-%d','%Y/%m/%d','%Y年%m月%d日','%Y-%m-%d %H:%M:%S']:
        try: return datetime.strptime(text,fmt).date().isoformat()
        except ValueError: pass
    raise IntakeError('DATE_FORMAT_INVALID')
