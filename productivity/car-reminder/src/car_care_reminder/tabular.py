"""Format sniffing, not extension guessing. No network and no Excel macros."""
from __future__ import annotations

import csv
import io
from dataclasses import dataclass
from datetime import date, datetime
from html.parser import HTMLParser
from pathlib import Path
import xml.etree.ElementTree as ET

from .util import normalized, text


@dataclass
class Table:
    name: str
    rows: list[list]


def decode_bytes(blob: bytes) -> str:
    encodings = ("utf-16",) if blob.startswith((b"\xff\xfe", b"\xfe\xff")) else ("utf-8-sig", "gb18030")
    for enc in encodings:
        try:
            return blob.decode(enc)
        except UnicodeDecodeError:
            pass
    raise ValueError("无法识别文本编码；请另存为 UTF-8 CSV")


class HTMLTables(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tables, self.table, self.row, self.cell = [], None, None, None

    def handle_starttag(self, tag, attrs):
        if tag == "table":
            if self.table is not None:
                raise ValueError("不支持嵌套 HTML 表格；请另存为标准 Excel")
            self.table = []
        elif tag == "tr" and self.table is not None:
            self.row = []
        elif tag in ("td", "th") and self.row is not None:
            if any(k in ("rowspan", "colspan") and v != "1" for k, v in attrs):
                raise ValueError("HTML 表格含合并单元格；请取消合并并另存为标准 Excel")
            self.cell = []
        elif tag == "br" and self.cell is not None:
            self.cell.append("\n")

    def handle_data(self, data):
        if self.cell is not None:
            self.cell.append(data)

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self.cell is not None:
            self.row.append("".join(self.cell).strip())
            self.cell = None
        elif tag == "tr" and self.row is not None:
            self.table.append(self.row)
            self.row = None
        elif tag == "table" and self.table is not None:
            self.tables.append(Table(f"表{len(self.tables) + 1}", self.table))
            self.table = None


def read_tables(blob: bytes, suffix: str) -> tuple[str, list[Table]]:
    if not blob:
        raise ValueError("文件为空或尚未导出完成")
    if blob.startswith(b"PK"):
        from openpyxl import load_workbook
        wb = load_workbook(io.BytesIO(blob), read_only=True, data_only=False)
        try:
            tables = []
            for ws in wb.worksheets:
                rows = []
                for row in ws.iter_rows():
                    if any(c.data_type == "f" for c in row):
                        raise ValueError("导入文件含公式；请导出静态值以免读取过期的公式缓存")
                    rows.append([c.value for c in row])
                tables.append(Table(ws.title, rows))
            return "xlsx", tables
        finally:
            wb.close()
    if blob.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"):
        import xlrd
        wb = xlrd.open_workbook(file_contents=blob, on_demand=True)
        try:
            tables = []
            for ws in wb.sheets():
                rows = []
                for i in range(ws.nrows):
                    rows.append([xlrd.xldate.xldate_as_datetime(c.value, wb.datemode)
                                 if c.ctype == xlrd.XL_CELL_DATE else c.value for c in ws.row(i)])
                tables.append(Table(ws.name, rows))
            return "xls-biff", tables
        finally:
            wb.release_resources()
    s = decode_bytes(blob)
    if "<table" in s[:20000].lower() and not ("<Workbook" in s[:2000] or "<ss:Workbook" in s[:2000]):
        parser = HTMLTables()
        parser.feed(s)
        if parser.table is not None or not parser.tables:
            raise ValueError("HTML 表格不完整")
        return "html-table", parser.tables
    if "<Workbook" in s[:2000] or "<ss:Workbook" in s[:2000]:
        if "<!DOCTYPE" in s.upper() or "<!ENTITY" in s.upper():
            raise ValueError("不支持含 DTD 的 XML")
        ns = {"s": "urn:schemas-microsoft-com:office:spreadsheet"}
        key = "{" + ns["s"] + "}"
        root = ET.fromstring(s)
        tables = []
        for ws in root.findall("s:Worksheet", ns):
            rows = []
            for row in ws.findall("s:Table/s:Row", ns):
                values = []
                for cell in row.findall("s:Cell", ns):
                    if any(key + k in cell.attrib for k in ("MergeAcross", "MergeDown", "Formula")):
                        raise ValueError("XML 表格含公式或合并单元格")
                    index = int(cell.attrib.get(key + "Index", len(values) + 1))
                    if index <= len(values):
                        raise ValueError("XML 列索引错误")
                    values.extend([None] * (index - len(values) - 1))
                    data = cell.find("s:Data", ns)
                    values.append(data.text if data is not None else "")
                rows.append(values)
            tables.append(Table(ws.attrib.get(key + "Name", "表"), rows))
        return "spreadsheetml", tables
    if suffix.lower() not in (".csv", ".tsv"):
        raise ValueError("文件不是有效的 XLS/Excel；若为纯文本请保存为 .csv/.tsv")
    try:
        dialect = csv.Sniffer().sniff(s[:16000], delimiters=",\t;")
    except csv.Error:
        dialect = csv.excel_tab if suffix.lower() == ".tsv" else csv.excel
    rows = list(csv.reader(io.StringIO(s, newline=""), dialect=dialect, strict=True))
    return "csv", [Table("CSV", rows)]


def map_rows(tables: list[Table], source: dict, field_map: dict) -> list[dict]:
    selected = tables if source["sheets"] == "*" else [t for t in tables if t.name in source["sheets"]]
    if source["sheets"] != "*" and {t.name for t in selected} != set(source["sheets"]):
        raise ValueError("配置的工作表不存在；请核对 sheets 名称")
    result = []
    for table in selected:
        if not any(any(text(x) for x in r) for r in table.rows):
            continue
        h = source["header_row"] - 1
        if h >= len(table.rows):
            raise ValueError(f"{table.name}：表头行不存在")
        headers = [text(x) for x in table.rows[h]]
        keys = [normalized(x) for x in headers]
        if len([x for x in keys if x]) != len(set(x for x in keys if x)):
            raise ValueError(f"{table.name}：存在重名表头")
        mapping = {}
        for field, aliases in field_map.items():
            candidates = [i for i, k in enumerate(keys) if k and k in {normalized(a) for a in aliases}]
            if len(candidates) > 1:
                raise ValueError(f"{table.name}：字段 {field} 对应多个列，请配置唯一表头")
            if candidates:
                mapping[field] = candidates[0]
        required = {"service_date", "project", "customer_id", "status", "refund"}
        missing = sorted(required - mapping.keys())
        if not ({"plate", "vehicle_id"} & mapping.keys()):
            missing.append("plate/vehicle_id")
        if missing:
            hint = "可能是客户档案，不能当作消费流水。" if not {"service_date", "project"} & mapping.keys() else ""
            raise ValueError(f"{table.name}：缺少必要字段 {', '.join(missing)}。{hint}请检查字段映射及 header_row")
        for row_number, row in enumerate(table.rows[h + 1:], start=h + 2):
            if not any(text(x) for x in row):
                continue
            if len(row) > len(headers) and any(text(x) for x in row[len(headers):]):
                raise ValueError(f"{table.name} 第 {row_number} 行列数超出表头，文件可能不完整")
            values = {k: (row[i] if i < len(row) else None) for k, i in mapping.items()}
            raw = {headers[i] or f"无标题列{i+1}": v for i, v in enumerate(row)}
            result.append({"sheet": table.name, "row": row_number, "values": values, "raw": raw})
    if not selected:
        raise ValueError("未找到可读取的工作表")
    return result
