from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from zoneinfo import ZoneInfo

DEFAULTS = {
    "timezone": "Asia/Shanghai",
    "source": {"adapter": "files", "namespace": "门店系统-本店", "folder": "imports",
               "header_row": 1, "sheets": "*", "settle_seconds": 5},
    "paths": {"database": "data/reminder.sqlite3", "rules": "config/project_rules.xlsx",
              "archive": "archive", "reports": "reports", "logs": "logs"},
    "business": {"confirmed": False, "valid_statuses": [],
                 "invalid_statuses": ["已取消", "已作废"],
                 "no_refund_statuses": ["无退款", "未退款"],
                 "full_refund_statuses": ["全额退款"],
                 "full_refund_action": "review"},
    "notifications": {"enabled": True, "lead_days_override": None},
    "field_map": {
        "order_id": ["订单编号", "订单号"], "line_id": ["订单明细编号", "明细编号"],
        "service_date": ["施工日期", "消费日期"], "customer_id": ["客户标识", "客户编号"],
        "plate": ["车牌号", "车牌"], "vehicle_id": ["车辆唯一编号", "车辆编号"],
        "project": ["项目名称", "消费项目"], "status": ["交易状态", "订单状态"],
        "refund": ["退款状态", "退款或冲销状态"],
        "updated_at": ["记录更新时间", "最后修改时间"]
    }
}


@dataclass
class Config:
    root: Path
    values: dict

    def path(self, name: str) -> Path:
        value = self.values["source"]["folder"] if name == "imports" else self.values["paths"][name]
        p = Path(value)
        return p if p.is_absolute() else self.root / p

    @property
    def timezone(self):
        return self.values["timezone"]


def load_config(root: Path) -> Config:
    root = root.resolve()
    data = json.loads((root / "config/settings.json").read_text(encoding="utf-8-sig"))
    for k in DEFAULTS:
        if k not in data:
            raise ValueError(f"配置缺少 {k}")
    ZoneInfo(data["timezone"])
    source = data["source"]
    if source["adapter"] != "files":
        raise ValueError("当前已实现适配器为 files；SCRM API/网页尚未接通")
    if not str(source["namespace"]).strip():
        raise ValueError("数据源 namespace 不能为空；不同门店应使用不同项目目录")
    if type(source["header_row"]) is not int or source["header_row"] < 1:
        raise ValueError("header_row 必须为正整数")
    if not isinstance(source["settle_seconds"], (int, float)) or source["settle_seconds"] < 0:
        raise ValueError("settle_seconds 必须为非负数字")
    if source["sheets"] != "*" and (not isinstance(source["sheets"], list) or not source["sheets"]):
        raise ValueError("sheets 必须为 * 或非空工作表名称列表")
    business = data["business"]
    if type(business["confirmed"]) is not bool:
        raise ValueError("business.confirmed 必须为 true/false")
    for k in ("valid_statuses", "invalid_statuses", "no_refund_statuses", "full_refund_statuses"):
        if not isinstance(business[k], list) or any(not isinstance(v, str) or not v.strip() for v in business[k]):
            raise ValueError(f"{k} 必须为非空字符串的列表")
    if set(business["valid_statuses"]) & set(business["invalid_statuses"]):
        raise ValueError("有效与无效交易状态不能重叠")
    if set(business["no_refund_statuses"]) & set(business["full_refund_statuses"]):
        raise ValueError("无退款与全额退款状态不能重叠")
    if business["full_refund_action"] not in ("review", "exclude"):
        raise ValueError("full_refund_action 必须为 review 或 exclude")
    if business["confirmed"] and not business["valid_statuses"]:
        raise ValueError("确认业务规则前必须填写 valid_statuses")
    n = data["notifications"]
    if type(n["enabled"]) is not bool:
        raise ValueError("notifications.enabled 必须为 true/false")
    lead = n["lead_days_override"]
    if lead is not None and (type(lead) is not int or lead < 0):
        raise ValueError("lead_days_override 必须为 null 或非负整数")
    for key in DEFAULTS["field_map"]:
        value = data["field_map"].get(key)
        if not isinstance(value, list) or any(not isinstance(x, str) for x in value):
            raise ValueError(f"field_map.{key} 必须为表头名称列表")
    cfg = Config(root, data)
    for name in ("archive", "reports", "logs"):
        cfg.path(name).mkdir(parents=True, exist_ok=True)
    cfg.path("database").parent.mkdir(parents=True, exist_ok=True)
    # A missing external import folder is an error; do not silently create a mistyped source.
    return cfg
