from __future__ import annotations

from pathlib import Path

from . import kousuan, wordsheet, zitie

MAKERS = {
    "zitie": zitie.build,
    "kousuan": kousuan.build,
    "wordsheet": wordsheet.build,
}

ALIASES = {
    "字帖": "zitie",
    "练字": "zitie",
    "口算": "kousuan",
    "算术": "kousuan",
    "单词": "wordsheet",
    "英语": "wordsheet",
}


def resolve_kind(kind: str) -> str:
    key = (kind or "").strip().lower()
    if key in MAKERS:
        return key
    if key in ALIASES:
        return ALIASES[key]
    for alias, target in ALIASES.items():
        if alias in key:
            return target
    raise ValueError(f"未知资料类型：{kind}（支持 {', '.join(MAKERS)}）")


def build(kind: str, brief: dict, out_dir: Path, formats: tuple[str, ...] = ("pdf",),
          notify=print) -> dict:
    return MAKERS[resolve_kind(kind)](brief, out_dir, formats=formats, notify=notify)
