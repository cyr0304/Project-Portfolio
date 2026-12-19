from __future__ import annotations

import io
import re
from datetime import date, datetime
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from .storage import rows
from .util import atomic_bytes

DETAIL_HEADERS = ["客户标识", "车牌号", "车辆唯一编号", "本次施工日期", "标准项目名称", "下次建议施工日期",
                  "周期间隔", "数据来源", "联系状态", "距到期天数", "周期编号", "依据记录编号"]


def write_sheet(wb, name, headers, values, widths=None):
    ws = wb.create_sheet(name)
    ws.sheet_view.showGridLines = False
    ws.append(headers)
    for row in values:
        ws.append(row)
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions
    ws.row_dimensions[1].height = 34
    for c in ws[1]:
        c.fill = PatternFill("solid", fgColor="203C56")
        c.font = Font(name="Microsoft YaHei", size=10, bold=True, color="FFFFFF")
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    for row in ws.iter_rows(min_row=2):
        ws.row_dimensions[row[0].row].height = 32 if name == "异常记录" else 24
        for c in row:
            c.font = Font(name="Microsoft YaHei", size=10, color="172C3E")
            c.alignment = Alignment(vertical="center", wrap_text=name == "异常记录")
            if isinstance(c.value, (date, datetime)):
                c.number_format = "yyyy-mm-dd" if isinstance(c.value, date) and not isinstance(c.value, datetime) else "yyyy-mm-dd hh:mm:ss"
            elif isinstance(c.value, str):
                # All external strings remain literal text, including =, +, @ and Excel control chars.
                c.value = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", c.value)[:32767]
                c.data_type = "s"
            if c.row % 2 == 0:
                c.fill = PatternFill("solid", fgColor="F0F4F8")
    for i, h in enumerate(headers, 1):
        width = widths[i - 1] if widths else max(18, min(28, len(h) * 2 + 2))
        ws.column_dimensions[get_column_letter(i)].width = width
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.orientation = "landscape"
    ws.page_setup.paperSize = ws.PAPERSIZE_A3
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.print_title_rows = "1:1"
    return ws


def detail_row(c, today):
    return [c["customer_id"], c["plate"], c["vehicle_id"], date.fromisoformat(c["service_date"]), c["project"],
            date.fromisoformat(c["due_date"]), f"{c['interval']} {'天' if c['mode'] == '固定天数' else '自然月'}",
            c["source"], c.get("contact_status", ""), (date.fromisoformat(c["due_date"]) - today).days,
            c.get("cycle_key", ""), c.get("record_key", c.get("base_record", ""))]


def generate_report(db, folder: Path, run_id: int, today: date, summary: dict, now: datetime, demo=False) -> Path:
    wb = Workbook()
    wb.remove(wb.active)
    summary_rows = [[k, v] for k, v in summary.items()]
    write_sheet(wb, "今日处理摘要", ["统计项", "结果"], summary_rows, [34, 110])
    cycles = rows(db, "SELECT * FROM cycles WHERE active=1 ORDER BY due_date,plate,project")
    today_history = rows(db, """SELECT h.*,c.cycle_key,c.contact_status FROM history h
        JOIN runs r ON r.id=h.first_run LEFT JOIN cycles c ON c.base_record=h.record_key AND c.active=1
        WHERE r.as_of=? ORDER BY h.service_date DESC,h.plate,h.project""", (today.isoformat(),))
    widths = [20, 18, 24, 20, 26, 24, 18, 46, 16, 18, 28, 28]
    write_sheet(wb, "今日新增施工", DETAIL_HEADERS, [detail_row(c, today) for c in today_history], widths)
    for label, low, high in (("今日到期", 0, 0), ("未来 7 天到期", 1, 7), ("未来 30 天到期", 1, 30), ("已逾期", -9999999, -1)):
        selected = [c for c in cycles if low <= (date.fromisoformat(c["due_date"]) - today).days <= high]
        write_sheet(wb, label, DETAIL_HEADERS, [detail_row(c, today) for c in selected], widths)
    # The card-consumption ledger is separate from recognized recurring services.
    # Canceled, refunded and unknown projects remain visible rather than disappearing.
    import json
    ledger, totals = [], {}
    for record in rows(db, """SELECT r.*,v.normalized_json,v.sheet,v.row_number,f.name AS filename
        FROM records r JOIN revisions v ON v.id=r.current_revision LEFT JOIN files f ON f.id=v.file_id
        ORDER BY v.id DESC"""):
        n = json.loads(record["normalized_json"])
        disposition = {"valid": "有效施工", "review": "待审核", "excluded": "已排除"}[record["disposition"]]
        service_date = date.fromisoformat(n["service_date"]) if n["service_date"] else None
        ledger.append([n["order_id"], n["line_id"], n["customer_id"], n["plate"], n["vehicle_id"], service_date,
                       n["project"], n["status"], n["refund"], disposition, n["updated_at"],
                       f"{record['filename']} / {record['sheet']} / 行{record['row_number']}", record["record_key"]])
        key = (n["service_date"], n["project"], n["status"], n["refund"], disposition)
        totals[key] = totals.get(key, 0) + 1
    write_sheet(wb, "卡消费记录台账", ["订单编号", "订单明细编号", "客户标识", "车牌号", "车辆唯一编号", "施工日期",
                                     "原项目名称", "交易状态", "退款或冲销状态", "识别结果", "源记录更新时间", "数据来源", "记录编号"],
                ledger, [24, 24, 20, 18, 24, 20, 30, 20, 24, 18, 34, 48, 28])
    write_sheet(wb, "每日卡消费统计", ["施工日期", "原项目名称", "交易状态", "退款或冲销状态", "识别结果", "明细条数（非消费金额）"],
                [[date.fromisoformat(k[0]) if k[0] else None, *k[1:], count] for k, count in sorted(totals.items(), reverse=True)],
                [20, 34, 22, 26, 22, 30])
    errors = rows(db, """SELECT e.*,f.name,v.sheet,v.row_number,v.normalized_json FROM exceptions e
        LEFT JOIN records r ON r.record_key=e.record_key LEFT JOIN revisions v ON v.id=r.current_revision
        LEFT JOIN files f ON f.id=v.file_id WHERE e.active=1 ORDER BY e.kind,e.exception_key""")
    error_rows = []
    for e in errors:
        n = json.loads(e["normalized_json"]) if e["normalized_json"] else {}
        error_rows.append([e["kind"], e["detail"], n.get("customer_id", ""), n.get("plate", ""), n.get("project", ""),
                           e["name"] or e["file_path"] or "配置", e["sheet"] or "", e["row_number"], e["record_key"] or ""])
    write_sheet(wb, "异常记录", ["异常类型", "原因与处理提示", "客户标识", "车牌号", "原项目名称", "来源文件", "工作表", "原始行号", "记录编号"],
                error_rows, [26, 90, 20, 18, 26, 48, 18, 14, 28])
    for ws in wb:
        ws.sheet_properties.tabColor = "B45309" if ws.title == "异常记录" else "203C56"
    out = io.BytesIO()
    wb.save(out)
    prefix = "合成测试_" if demo else ""
    path = folder / f"{prefix}周期施工提醒_{today.isoformat()}.xlsx"
    try:
        atomic_bytes(path, out.getvalue())
    except PermissionError:
        path = folder / f"{prefix}周期施工提醒_{today.isoformat()}_{now:%H%M%S}_{run_id}.xlsx"
        atomic_bytes(path, out.getvalue())
    # Per-run immutable copy permits auditing repeated runs and crash recovery.
    atomic_bytes(folder / "history" / f"run_{run_id:06d}.xlsx", out.getvalue())
    return path.resolve()
