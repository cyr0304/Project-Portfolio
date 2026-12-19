from __future__ import annotations

from pathlib import Path

from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from PIL import ImageFont

FONT_DIR = Path(r"C:\Windows\Fonts")

FAMILIES: dict[str, list[str]] = {
    "kai": ["simkai.ttf", "STKAITI.TTF", "simfang.ttf", "msyh.ttc"],
    "hei": ["simhei.ttf", "Deng.ttf", "msyhbd.ttc"],
    "yh": ["msyh.ttc", "Deng.ttf", "simhei.ttf"],
    "yhb": ["msyhbd.ttc", "Dengb.ttf", "simhei.ttf"],
}

PIL_FAMILY: dict[str, str] = {
    "kai": "kai",
    "hei": "hei",
    "yh": "yh",
    "yhb": "yhb",
}

_registered = False


def font_path(family: str) -> Path:
    for name in FAMILIES.get(family, FAMILIES["yh"]):
        p = FONT_DIR / name
        if p.exists():
            return p
    raise FileNotFoundError(f"找不到字体：{family}（{FONT_DIR}）")


def register_pdf_fonts() -> dict[str, str]:
    """注册 PDF 字体，返回逻辑名 → 实际字体文件。"""
    global _registered
    mapping = {
        "Kai": "kai",
        "Hei": "hei",
        "YH": "yh",
        "YHB": "yhb",
    }
    used: dict[str, str] = {}
    for logical, family in mapping.items():
        path = font_path(family)
        if not _registered:
            kwargs = {"subfontIndex": 0} if path.suffix.lower() == ".ttc" else {}
            try:
                pdfmetrics.registerFont(TTFont(logical, str(path), **kwargs))
            except Exception:
                # ttc 注册失败时退回到 hei
                fallback = font_path("hei")
                pdfmetrics.registerFont(TTFont(logical, str(fallback)))
                path = fallback
        used[logical] = path.name
    _registered = True
    return used


def pil_font(family: str, size: int) -> ImageFont.FreeTypeFont:
    path = font_path(PIL_FAMILY.get(family, family))
    index = 0
    return ImageFont.truetype(str(path), size, index=index)


def image_font_names() -> dict[str, str]:
    return {"kai": font_path("kai").name, "yh": font_path("yh").name,
            "yhb": font_path("yhb").name, "hei": font_path("hei").name}
