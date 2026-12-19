"""图文卡片生成：3:4 竖版，封面 + 内容卡，Pillow 绘制。"""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

BG = (247, 242, 232)
INK = (30, 27, 22)
MUTED = (107, 99, 87)
ACCENT = (194, 73, 47)
ACCENT2 = (37, 99, 95)
LINE = (222, 212, 196)

BOLD = "C:/Windows/Fonts/msyhbd.ttc"
REGULAR = "C:/Windows/Fonts/msyh.ttc"


def _font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def wrap(draw: ImageDraw.ImageDraw, text: str, font, max_width: int) -> list[str]:
    lines: list[str] = []
    current = ""
    for char in str(text):
        if char == "\n":
            lines.append(current)
            current = ""
            continue
        candidate = current + char
        if draw.textlength(candidate, font=font) <= max_width:
            current = candidate
        else:
            lines.append(current)
            current = char
    if current:
        lines.append(current)
    return [line for line in lines if line != ""] or [""]


def _draw_lines(draw, lines, font, x, y, gap, fill=INK) -> int:
    for line in lines:
        draw.text((x, y), line, font=font, fill=fill)
        y += font.size + gap
    return y


def make_cover(brief: dict, copy: dict, out: Path, cfg: dict) -> Path:
    width, height = cfg["market"].get("cover_size", [1242, 1656])
    image = Image.new("RGB", (width, height), BG)
    draw = ImageDraw.Draw(image)
    margin = 96
    draw.rectangle([0, 0, width, 18], fill=ACCENT)

    label_font = _font(REGULAR, 40)
    draw.text((margin, 96), f"原创图文 · {brief.get('audience', '')}", font=label_font, fill=MUTED)

    title = copy.get("title") or brief.get("topic", "")
    title_font = _font(BOLD, 104)
    lines = wrap(draw, title, title_font, width - margin * 2)
    y = 250
    y = _draw_lines(draw, lines[:4], title_font, margin, y, 18)

    subtitle = copy.get("cover_subtitle") or brief.get("angle", "")
    if subtitle:
        sub_font = _font(REGULAR, 52)
        sub_lines = wrap(draw, subtitle, sub_font, width - margin * 2)
        y = _draw_lines(draw, sub_lines[:2], sub_font, margin, y + 28, 12, MUTED)

    points = brief.get("points") or []
    bullet_font = _font(BOLD, 58)
    y = max(y + 120, 820)
    for index, point in enumerate(points[:3]):
        draw.ellipse([margin, y + 20, margin + 20, y + 40], fill=ACCENT)
        point_lines = wrap(draw, str(point), bullet_font, width - margin * 2 - 64)
        y = _draw_lines(draw, point_lines[:2], bullet_font, margin + 50, y, 10)
        y += 44
        if y > height - 300:
            break

    footer_font = _font(REGULAR, 38)
    draw.text((margin, height - 120), brief.get("footer", "整理不易，收藏备用"), font=footer_font, fill=MUTED)
    draw.text((width - margin - 90, height - 120), "01", font=footer_font, fill=MUTED)

    out.parent.mkdir(parents=True, exist_ok=True)
    image.save(out, "PNG")
    return out


def make_card(index: int, heading: str, body: str, out: Path, cfg: dict, total: int) -> Path:
    width, height = cfg["market"].get("cover_size", [1242, 1656])
    image = Image.new("RGB", (width, height), BG)
    draw = ImageDraw.Draw(image)
    margin = 96
    draw.rectangle([0, 0, 14, height], fill=ACCENT2)

    number_font = _font(BOLD, 72)
    draw.text((margin, 88), f"{index:02d}", font=number_font, fill=ACCENT)

    heading_font = _font(BOLD, 82)
    y = 240
    y = _draw_lines(draw, wrap(draw, heading, heading_font, width - margin * 2)[:3], heading_font, margin, y, 16)

    body_font = _font(REGULAR, 52)
    body_lines = wrap(draw, body, body_font, width - margin * 2)
    y += 60
    max_lines = 12
    y = _draw_lines(draw, body_lines[:max_lines], body_font, margin, y, 24)

    draw.line([margin, height - 170, width - margin, height - 170], fill=LINE, width=2)
    footer_font = _font(REGULAR, 36)
    draw.text((margin, height - 130), "收藏起来慢慢看", font=footer_font, fill=MUTED)
    draw.text((width - margin - 90, height - 130), f"{index:02d}/{total:02d}", font=footer_font, fill=MUTED)

    out.parent.mkdir(parents=True, exist_ok=True)
    image.save(out, "PNG")
    return out


def generate(brief: dict, copy: dict, images_dir: Path, cfg: dict, count: int | None = None) -> list[Path]:
    count = count or int(cfg["market"].get("cards_default", 4))
    count = max(2, min(9, count))
    produced: list[Path] = []
    produced.append(make_cover(brief, copy, images_dir / "cover.png", cfg))
    points = list(brief.get("points") or [])
    details = list(brief.get("details") or [])
    audience = brief.get("audience", "")
    angle = brief.get("angle", "")
    for index in range(1, count):
        point = points[(index - 1) % len(points)] if points else brief.get("topic", "")
        detail = details[index - 1] if index - 1 < len(details) and details[index - 1] else ""
        if not detail:
            detail = f"这一条的关键是：{angle or '把动作做小、做顺'}。{audience or '新手'}今天就能试一次，先做一周再复盘。"
        produced.append(make_card(index + 1, str(point), detail, images_dir / f"card-{index}.png", cfg, count))
    return produced
