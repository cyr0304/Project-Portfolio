from __future__ import annotations

import io
import re
from dataclasses import asdict, dataclass
from pathlib import Path

from openpyxl import load_workbook

from .util import digest, normalized, text

RULE_HEADERS = ["标准项目名称", "项目名称别名", "周期计算方式", "周期间隔", "提前提醒天数", "是否启用", "特殊处理说明"]


@dataclass(frozen=True)
class Rule:
    name: str
    aliases: list[str]
    mode: str
    interval: int
    lead_days: int
    enabled: bool
    notes: str = ""


def load_rules(path: Path) -> tuple[list[Rule], str]:
    wb = load_workbook(io.BytesIO(path.read_bytes()), data_only=False, read_only=True)
    try:
        ws = wb["项目规则"]
        rows = list(ws.values)
        headers = [text(x) for x in rows[0]]
        if headers != RULE_HEADERS:
            raise ValueError("项目规则表头不符；请保留模板的七列表头及工作表名 项目规则")
        rules, names, aliases = [], set(), {}
        for number, row in enumerate(rows[1:], 2):
            if not any(text(x) for x in row):
                continue
            if any(isinstance(x, str) and x.startswith("=") for x in row):
                raise ValueError(f"规则第 {number} 行不能使用公式")
            name, alias, mode, interval, lead, enabled, notes = (list(row) + [None] * 7)[:7]
            name, mode, enabled = text(name), text(mode), normalized(enabled)
            if not name or name in names:
                raise ValueError(f"规则第 {number} 行项目名称为空或重复")
            if enabled not in ("是", "否", "true", "false", "1", "0"):
                raise ValueError(f"规则第 {number} 行是否启用必须填 是/否")
            is_enabled = enabled in ("是", "true", "1")
            if mode not in ("固定天数", "自然月"):
                raise ValueError(f"规则第 {number} 行周期计算方式只能为 固定天数/自然月")
            if isinstance(interval, bool) or not isinstance(interval, (int, float)) or int(interval) != interval or not 1 <= interval <= 36500:
                raise ValueError(f"规则第 {number} 行周期间隔必须为 1～36500 的整数")
            if isinstance(lead, bool) or not isinstance(lead, (int, float)) or int(lead) != lead or not 0 <= lead <= 36500:
                raise ValueError(f"规则第 {number} 行提前提醒天数必须为非负整数")
            rule = Rule(name, [a.strip() for a in re.split(r"[;；|\n]", text(alias)) if a.strip()],
                        mode, int(interval), int(lead), is_enabled, text(notes))
            for a in [rule.name] + rule.aliases:
                key = normalized(a)
                if key in aliases and aliases[key] != name:
                    raise ValueError(f"项目别名 {a} 同时属于多个项目，请确认后再运行")
                aliases[key] = name
            names.add(name)
            rules.append(rule)
        return rules, digest([asdict(r) for r in rules])
    finally:
        wb.close()


def rule_index(rules: list[Rule]) -> dict[str, Rule]:
    return {normalized(alias): rule for rule in rules for alias in [rule.name] + rule.aliases}
