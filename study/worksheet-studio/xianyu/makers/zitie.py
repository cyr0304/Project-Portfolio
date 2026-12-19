from __future__ import annotations

import math
from pathlib import Path

from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from . import fonts
from .preview import pdf_preview

PAGE_W, PAGE_H = A4
MARGIN_X = 42
MARGIN_TOP = 46
MARGIN_BOTTOM = 42


def _chars(params: dict) -> list[str]:
    raw = params.get("chars") or "一二三四五六七八九十上下人口手大小天日月水火木土山石田禾"
    if isinstance(raw, str):
        parts = [c.strip() for c in raw.replace("，", ",").replace(" ", ",").split(",")]
        chars: list[str] = []
        for part in parts:
            if not part:
                continue
            chars.extend(list(part) if len(part) > 1 else [part])
    else:
        chars = [str(c) for c in raw]
    seen: set[str] = set()
    out = []
    for c in chars:
        if c not in seen:
            seen.add(c)
            out.append(c)
    return out or ["一"]


def _draw_cell(c: canvas.Canvas, x: float, y: float, size: float, grid: str,
               char: str | None, gray: bool = False) -> None:
    c.saveState()
    c.setStrokeColorRGB(0.72, 0.72, 0.72)
    c.setLineWidth(0.9)
    c.rect(x, y, size, size, stroke=1, fill=0)
    if grid in ("tian", "mi"):
        c.setStrokeColorRGB(0.86, 0.86, 0.86)
        c.setLineWidth(0.5)
        c.setDash(3, 3)
        c.line(x + size / 2, y, x + size / 2, y + size)
        c.line(x, y + size / 2, x + size, y + size / 2)
        if grid == "mi":
            c.line(x, y, x + size, y + size)
            c.line(x, y + size, x + size, y)
        c.setDash()
    if char:
        c.setFont("Kai", size * 0.74)
        if gray:
            c.setFillColorRGB(0.76, 0.76, 0.76)
        else:
            c.setFillColorRGB(0.05, 0.05, 0.05)
        c.drawCentredString(x + size / 2, y + size * 0.27, char)
    c.restoreState()


def _page_header(c: canvas.Canvas, title: str, subtitle: str, page: int, pages: int) -> float:
    c.setFillColorRGB(0.06, 0.09, 0.16)
    c.setFont("YHB", 19)
    c.drawCentredString(PAGE_W / 2, PAGE_H - 56, title)
    c.setFillColorRGB(0.42, 0.45, 0.5)
    c.setFont("YH", 9.5)
    c.drawCentredString(PAGE_W / 2, PAGE_H - 74, subtitle)
    c.setFont("YH", 9.5)
    c.setFillColorRGB(0.25, 0.28, 0.33)
    c.drawString(MARGIN_X, PAGE_H - 96, "姓名：______________")
    c.drawRightString(PAGE_W - MARGIN_X, PAGE_H - 96, "日期：______________")
    c.setStrokeColorRGB(0.88, 0.88, 0.88)
    c.setLineWidth(0.6)
    c.line(MARGIN_X, PAGE_H - 104, PAGE_W - MARGIN_X, PAGE_H - 104)
    c.setFillColorRGB(0.55, 0.58, 0.62)
    c.setFont("YH", 8.5)
    c.drawCentredString(PAGE_W / 2, MARGIN_BOTTOM - 14,
                        f"第 {page} / {pages} 页 · 电子资料 · 打印后使用")
    return PAGE_H - 116


def build(brief: dict, out_dir: Path, formats: tuple[str, ...] = ("pdf",),
          notify=print) -> dict:
    params = brief.get("params", {}) or {}
    title = str(params.get("sheet_title") or brief.get("title") or "练字字帖")
    chars = _chars(params)
    grid = str(params.get("grid", "tian"))
    copies = int(params.get("copies", 1))       # 每个字描红次数
    cols = int(params.get("cols", 5))
    rows = int(params.get("rows", 7))
    blank_after = int(params.get("blank_after", 1))   # 每个字后面留几个空格临写

    rows_per_page = rows
    total_chars = len(chars)
    pages = max(1, math.ceil(total_chars / rows_per_page))
    if int(params.get("pages") or 0) > pages:
        pages = int(params.get("pages"))

    out_dir.mkdir(parents=True, exist_ok=True)
    stem = str(params.get("file_stem") or "练字字帖")
    result: dict = {"pages": pages, "chars": len(chars), "files": []}
    subtitle = f"{'田字格' if grid == 'tian' else '米字格' if grid == 'mi' else '方格'} · {len(chars)} 个常用字 · 描红 {copies} 次"
    fonts.register_pdf_fonts()

    if "pdf" in formats:
        pdf_path = out_dir / f"{stem}.pdf"
        c = canvas.Canvas(str(pdf_path), pagesize=A4)
        c.setTitle(title)
        c.setAuthor("自制原创")
        avail_w = PAGE_W - 2 * MARGIN_X
        grid_bottom = 64
        cell = min(avail_w / cols, (PAGE_H - 132 - grid_bottom) / rows)
        offset_x = MARGIN_X + (avail_w - cell * cols) / 2
        for p in range(pages):
            top_y = _page_header(c, title, subtitle, p + 1, pages)
            for r in range(rows):
                char_idx = p * rows + r
                y = top_y - (r + 1) * cell
                for col in range(cols):
                    x = offset_x + col * cell
                    if char_idx >= total_chars:
                        _draw_cell(c, x, y, cell, grid, None)
                        continue
                    char = chars[char_idx]
                    if col < copies:
                        _draw_cell(c, x, y, cell, grid, char, gray=True)
                    elif col == copies:
                        _draw_cell(c, x, y, cell, grid, char, gray=False)
                    else:
                        _draw_cell(c, x, y, cell, grid, None)
            c.showPage()
        c.save()
        result["files"].append(pdf_path)
        prev = out_dir / "preview.png"
        previews = pdf_preview(pdf_path, prev, pages=min(2, pages))
        if previews:
            result["preview"] = previews[0]
        notify(f"  ✓ PDF：{pdf_path.name}（{pages} 页）")

    if "docx" in formats:
        from docx import Document
        from docx.shared import Cm

        from .docx_util import add_heading, add_note, cell_text, set_table_borders

        doc = Document()
        section = doc.sections[0]
        section.top_margin = Cm(1.6)
        add_heading(doc, title, 20)
        add_note(doc, subtitle)
        doc.add_paragraph("姓名：____________    日期：____________")
        for p in range(pages):
            table = doc.add_table(rows=rows, cols=cols)
            set_table_borders(table)
            for r in range(rows):
                char_idx = p * rows + r
                for col in range(cols):
                    cell = table.cell(r, col)
                    if char_idx >= total_chars:
                        cell_text(cell, "")
                        continue
                    char = chars[char_idx]
                    if col < copies:
                        cell_text(cell, char, gray=True)
                    elif col == copies:
                        cell_text(cell, char)
                    else:
                        cell_text(cell, "")
            if p < pages - 1:
                doc.add_page_break()
        docx_path = out_dir / f"{stem}.docx"
        doc.save(str(docx_path))
        result["files"].append(docx_path)
        notify(f"  ✓ DOCX：{docx_path.name}")

    return result
