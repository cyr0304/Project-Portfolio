from __future__ import annotations

from pathlib import Path

from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from . import fonts
from .preview import pdf_preview

PAGE_W, PAGE_H = A4
MARGIN_X = 52


def _words(params: dict) -> list[dict]:
    raw = params.get("words") or []
    if isinstance(raw, str):
        raw = [line for line in raw.replace("\r", "").split("\n") if line.strip()]
    out: list[dict] = []
    for entry in raw:
        if isinstance(entry, dict):
            out.append(
                {
                    "word": str(entry.get("word", "")).strip(),
                    "phonetic": str(entry.get("phonetic", "")).strip(),
                    "meaning": str(entry.get("meaning", "")).strip(),
                }
            )
        else:
            text = str(entry)
            for sep in ("|", "/", "　"):
                if sep in text:
                    parts = [p.strip() for p in text.split(sep)]
                    break
            else:
                parts = [text.strip()]
            parts += [""] * (3 - len(parts))
            out.append({"word": parts[0], "phonetic": parts[1], "meaning": parts[2]})
    return [w for w in out if w["word"]]


def _line(c: canvas.Canvas, x: float, y: float, width: float, dashed: bool = False) -> None:
    c.saveState()
    c.setStrokeColorRGB(0.82, 0.82, 0.85)
    c.setLineWidth(0.6)
    if dashed:
        c.setDash(4, 4)
    c.line(x, y, x + width, y)
    c.restoreState()


def _header(c: canvas.Canvas, title: str, subtitle: str, page: int, pages: int) -> float:
    c.setFont("YHB", 19)
    c.setFillColorRGB(0.06, 0.09, 0.16)
    c.drawCentredString(PAGE_W / 2, PAGE_H - 56, title)
    c.setFont("YH", 9.5)
    c.setFillColorRGB(0.42, 0.45, 0.5)
    c.drawCentredString(PAGE_W / 2, PAGE_H - 74, subtitle)
    c.setFont("YH", 10)
    c.setFillColorRGB(0.25, 0.28, 0.33)
    c.drawString(MARGIN_X, PAGE_H - 96, "姓名：______________")
    c.drawRightString(PAGE_W - MARGIN_X, PAGE_H - 96, "日期：______________")
    c.setStrokeColorRGB(0.88, 0.88, 0.88)
    c.setLineWidth(0.6)
    c.line(MARGIN_X, PAGE_H - 104, PAGE_W - MARGIN_X, PAGE_H - 104)
    c.setFillColorRGB(0.55, 0.58, 0.62)
    c.setFont("YH", 8.5)
    c.drawCentredString(PAGE_W / 2, 26, f"第 {page} / {pages} 页 · 电子资料 · 打印后使用")
    return PAGE_H - 126


def build(brief: dict, out_dir: Path, formats: tuple[str, ...] = ("pdf",),
          notify=print) -> dict:
    params = brief.get("params", {}) or {}
    title = str(params.get("sheet_title") or brief.get("title") or "英语单词表")
    words = _words(params)
    lines = int(params.get("lines", 3))
    block_h = 58 + lines * 26
    rows_per_page = max(1, int((PAGE_H - 150) // block_h))
    pages = max(1, -(-len(words) // rows_per_page))
    subtitle = f"共 {len(words)} 个单词 · 每词临写 {lines} 行"

    out_dir.mkdir(parents=True, exist_ok=True)
    stem = str(params.get("file_stem") or "英语单词表")
    result: dict = {"pages": pages, "count": len(words), "files": []}
    fonts.register_pdf_fonts()

    if "pdf" in formats:
        pdf_path = out_dir / f"{stem}.pdf"
        c = canvas.Canvas(str(pdf_path), pagesize=A4)
        c.setTitle(title)
        c.setAuthor("自制原创")
        width = PAGE_W - 2 * MARGIN_X
        for p in range(pages):
            top = _header(c, title, subtitle, p + 1, pages)
            for i, word in enumerate(words[p * rows_per_page : (p + 1) * rows_per_page]):
                y = top - i * block_h
                c.setFont("Kai", 25)
                c.setFillColorRGB(0.08, 0.08, 0.1)
                c.drawString(MARGIN_X, y, word["word"])
                c.setFont("YH", 9.5)
                c.setFillColorRGB(0.45, 0.48, 0.52)
                if word["phonetic"]:
                    c.drawString(MARGIN_X + 8, y - 15, word["phonetic"])
                if word["meaning"]:
                    c.drawString(MARGIN_X + width * 0.5, y - 4, word["meaning"])
                guide_top = y - 30
                for ln in range(lines):
                    gy = guide_top - ln * 26
                    _line(c, MARGIN_X, gy, width, dashed=(ln % 2 == 1))
                    if ln == 0:
                        c.setFont("Kai", 17)
                        c.setFillColorRGB(0.86, 0.86, 0.88)
                        c.drawString(MARGIN_X + 4, gy + 4, word["word"])
            c.showPage()
        c.save()
        result["files"].append(pdf_path)
        previews = pdf_preview(pdf_path, out_dir / "preview.png", pages=min(2, pages))
        if previews:
            result["preview"] = previews[0]
        notify(f"  ✓ PDF：{pdf_path.name}（{pages} 页，{len(words)} 词）")

    if "docx" in formats:
        from docx import Document
        from docx.shared import Cm, Pt

        from .docx_util import add_heading, add_note

        doc = Document()
        doc.sections[0].top_margin = Cm(1.6)
        add_heading(doc, title, 20)
        add_note(doc, subtitle)
        doc.add_paragraph("姓名：____________    日期：____________")
        for word in words:
            para = doc.add_paragraph()
            run = para.add_run(f"{word['word']}  {word['phonetic']}  {word['meaning']}")
            run.font.name = "楷体"
            run.font.size = Pt(18)
            for ln in range(lines):
                line = doc.add_paragraph()
                lr = line.add_run("_" * 46 if ln % 2 else "﹍" * 46)
                lr.font.name = "微软雅黑"
                lr.font.size = Pt(10)
                lr.font.color.rgb = __import__("docx").shared.RGBColor(0xC0, 0xC0, 0xC0)
        docx_path = out_dir / f"{stem}.docx"
        doc.save(str(docx_path))
        result["files"].append(docx_path)
        notify(f"  ✓ DOCX：{docx_path.name}")

    return result
