from __future__ import annotations

import csv
import io
import json
from copy import deepcopy
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

from .config import DEFAULTS
from .reports import write_sheet
from .rules import RULE_HEADERS
from .util import atomic_bytes

IMPORT_HEADERS = ["订单编号", "订单明细编号", "施工日期", "客户标识", "车牌号", "车辆唯一编号", "项目名称", "交易状态", "退款状态", "记录更新时间"]


def initialize(root: Path):
    root.mkdir(parents=True, exist_ok=True)
    for name in ("config", "imports", "archive", "reports", "logs", "data"):
        (root / name).mkdir(exist_ok=True)
    settings = root / "config/settings.json"
    if not settings.exists():
        atomic_bytes(settings, json.dumps(DEFAULTS, ensure_ascii=False, indent=2).encode("utf-8"))
    rules = root / "config/project_rules.xlsx"
    if not rules.exists():
        wb = Workbook()
        wb.remove(wb.active)
        ws = write_sheet(wb, "项目规则", RULE_HEADERS,
                         [["测试项目 A", "测试A;测试项目A", "固定天数", 90, 7, "否", "仅演示格式，须用门店确认的项目周期替换；不要直接启用为真实服务"]],
                         [28, 48, 24, 18, 22, 18, 100])
        for row in ws.iter_rows(min_row=2):
            for c in row:
                c.fill = PatternFill("solid", fgColor="FFF2CC")
        for col, formula in (("C", '"固定天数,自然月"'), ("F", '"是,否"')):
            dv = DataValidation(type="list", formula1=formula, allow_blank=False)
            dv.errorTitle, dv.error, dv.showErrorMessage = "填写错误", "请从下拉列表选择", True
            ws.add_data_validation(dv)
            dv.add(f"{col}2:{col}5000")
        buffer = io.BytesIO()
        wb.save(buffer)
        atomic_bytes(rules, buffer.getvalue())
    template = root / "config/消费明细导入模板.xlsx"
    if not template.exists():
        wb = Workbook()
        wb.remove(wb.active)
        write_sheet(wb, "消费明细", IMPORT_HEADERS, [], [22, 22, 22, 22, 20, 24, 28, 20, 20, 28])
        buf = io.BytesIO()
        wb.save(buf)
        atomic_bytes(template, buf.getvalue())


def create_demo(root: Path):
    """Synthetic records only. Always a separate subproject, no notification by default."""
    demo = root / "demo"
    initialize(demo)
    cfg = deepcopy(DEFAULTS)
    cfg["source"]["settle_seconds"] = 0
    cfg["source"]["namespace"] = "仅合成测试-不是真实客户"
    cfg["business"]["confirmed"] = True
    cfg["business"]["valid_statuses"] = ["已完成"]
    cfg["business"]["full_refund_action"] = "exclude"
    cfg["notifications"]["enabled"] = False
    atomic_bytes(demo / "config/settings.json", json.dumps(cfg, ensure_ascii=False, indent=2).encode())
    from openpyxl import load_workbook
    wb = load_workbook(demo / "config/project_rules.xlsx")
    wb["项目规则"]["F2"] = "是"
    wb.save(demo / "config/project_rules.xlsx")
    from datetime import timedelta
    from .util import local_now
    today = local_now(cfg["timezone"]).date()
    examples = []
    for i, offset in enumerate((0, 3, 15, -12), 1):
        examples.append([f"TEST-ONLY-{i}", "1", str(today - timedelta(days=90 - offset)), f"合成客户{i}",
                         f"测试车{i:03}", "", "测试A", "已完成", "无退款", str(today) + " 12:00:00"])
    examples.append(["TEST-ONLY-ERROR", "1", str(today), "合成异常客户", "", "", "未知测试项目", "已完成", "部分退款", ""])
    s = io.StringIO(newline="")
    writer = csv.writer(s)
    writer.writerow(IMPORT_HEADERS)
    writer.writerows(examples)
    atomic_bytes(demo / "imports/仅合成测试数据.csv", s.getvalue().encode("utf-8-sig"))
    return demo
