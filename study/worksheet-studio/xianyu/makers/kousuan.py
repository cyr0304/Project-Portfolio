from __future__ import annotations

import math
import random
from pathlib import Path

from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from . import fonts
from .preview import pdf_preview

PAGE_W, PAGE_H = A4
MARGIN_X = 46


def _make_problems(params: dict) -> list[tuple[str, int]]:
    hi = int(params.get("range", 20))
    count = int(params.get("count", 60))
    ops = params.get("ops") or ["+"]
    if isinstance(ops, str):
        ops = list(ops)
    ops = [o for o in ops if o in ("+", "-")] or ["+"]
    allow_carry = bool(params.get("allow_carry", False))
    allow_borrow = bool(params.get("allow_borrow", False))
    rng = random.Random(int(params.get("seed", 20261106)))

    # 先把合法题目全部枚举出来，再打乱取前 count 题：
    # 同一批里不出重复题，避免家长一眼看出"这题刚做过"。
    pool: list[tuple[str, int]] = []
    if "+" in ops:
        for a in range(hi + 1):
            for b in range(hi - a + 1):
                if not allow_carry and (a % 10) + (b % 10) >= 10:
                    continue
                pool.append((f"{a} + {b}", a + b))
    if "-" in ops:
        for a in range(1, hi + 1):
            for b in range(a + 1):
                if not allow_borrow and (b % 10) > (a % 10):
                    continue
                pool.append((f"{a} - {b}", a - b))

    out: list[tuple[str, int]] = []
    while pool and len(out) < count:
        rng.shuffle(pool)
        # 合法题不够 count 时才会进入第二轮，此时允许重复
        out.extend(pool[: count - len(out)])
    return out


def _header(c: canvas.Canvas, title: str, subtitle: str, page: int, pages: int) -> float:
    # 标题超宽时自动缩字号，避免长标题被裁到页边外
    size = 19.0
    max_w = PAGE_W - 2 * MARGIN_X
    while size > 11.0 and c.stringWidth(title, "YHB", size) > max_w:
        size -= 0.5
    c.setFont("YHB", size)
    c.setFillColorRGB(0.06, 0.09, 0.16)
    c.drawCentredString(PAGE_W / 2, PAGE_H - 56, title)
    c.setFont("YH", 9.5)
    c.setFillColorRGB(0.42, 0.45, 0.5)
    c.drawCentredString(PAGE_W / 2, PAGE_H - 74, subtitle)
    c.setFont("YH", 10)
    c.setFillColorRGB(0.25, 0.28, 0.33)
    c.drawString(MARGIN_X, PAGE_H - 96, "姓名：______________")
    c.drawString(PAGE_W / 2 + 20, PAGE_H - 96, "用时：______ 分  正确：______ 题")
    c.setStrokeColorRGB(0.88, 0.88, 0.88)
    c.line(MARGIN_X, PAGE_H - 104, PAGE_W - MARGIN_X, PAGE_H - 104)
    c.setFillColorRGB(0.55, 0.58, 0.62)
    c.setFont("YH", 8.5)
    c.drawCentredString(PAGE_W / 2, 26, f"第 {page} / {pages} 页 · 电子资料 · 打印后使用")
    return PAGE_H - 124


def build(brief: dict, out_dir: Path, formats: tuple[str, ...] = ("pdf",),
          notify=print) -> dict:
    params = brief.get("params", {}) or {}
    title = str(params.get("sheet_title") or brief.get("title") or "口算练习题")
    problems = _make_problems(params)
    cols = int(params.get("cols", 3))
    row_h = float(params.get("row_height", 30))
    numbered_group = int(params.get("group", 20))
    with_answers = bool(params.get("answers", True))
    problems_per_page = int(params.get("per_page", 0) or 0)
    if problems_per_page <= 0:
        # 默认按 60 题/页估页数，再把题量均分到每页：
        # 否则 140 题会排成 60/60/20，最后一张半页很空，也不符合"一天一页"
        base_pages = max(1, math.ceil(len(problems) / 60)) if problems else 1
        problems_per_page = max(1, math.ceil(len(problems) / base_pages))
    pages = max(1, math.ceil(len(problems) / problems_per_page))
    subtitle = f"共 {len(problems)} 题 · {params.get('range', 20)} 以内"
    if not params.get("allow_carry", False) and "+" in "".join(params.get("ops") or ["+"]):
        subtitle += " · 不进位"
    if not params.get("allow_borrow", False) and "-" in "".join(params.get("ops") or []):
        subtitle += " · 不退位"

    out_dir.mkdir(parents=True, exist_ok=True)
    stem = str(params.get("file_stem") or "口算练习题")
    result: dict = {"pages": pages + (1 if with_answers else 0), "count": len(problems), "files": []}
    total_pages = pages + (1 if with_answers else 0)
    fonts.register_pdf_fonts()

    if "pdf" in formats:
        pdf_path = out_dir / f"{stem}.pdf"
        c = canvas.Canvas(str(pdf_path), pagesize=A4)
        c.setTitle(title)
        c.setAuthor("自制原创")
        per_row = cols
        col_w = (PAGE_W - 2 * MARGIN_X) / per_row
        fsize = 15
        # 题号位数不定（1. / 140.），按最大宽度留固定栏位，
        # 否则第 100 题之后会变成 "124.18 - 10 =" 粘在一起
        num_box = max(c.stringWidth(f"{n}.", "Kai", fsize) for n in (1, max(len(problems), 1))) + 6
        max_expr_w = max((c.stringWidth(e, "Kai", fsize) for e, _ in problems), default=0)
        eq_off = num_box + max_expr_w + 5
        line_len = min(58.0, max(34.0, col_w - eq_off - 22))
        page_rows = max(1, math.ceil(min(len(problems), problems_per_page) / per_row))
        avail_h = PAGE_H - 170
        row_h_eff = min(float(params.get("row_height", 46)), max(28.0, avail_h / page_rows))
        rows_per_page = max(1, int(avail_h // row_h_eff))
        for p in range(pages):
            top = _header(c, title, subtitle, p + 1, total_pages)
            chunk = problems[p * problems_per_page : (p + 1) * problems_per_page]
            for i, (expr, _ans) in enumerate(chunk):
                r, col = divmod(i, per_row)
                if r >= rows_per_page:
                    break
                x = MARGIN_X + col * col_w
                y = top - r * row_h_eff
                c.setFont("Kai", fsize)
                c.setFillColorRGB(0.08, 0.08, 0.1)
                num = p * problems_per_page + i + 1
                c.drawRightString(x + num_box - 6, y, f"{num}.")
                c.drawString(x + num_box, y, expr)
                eq_x = x + num_box + c.stringWidth(expr, "Kai", fsize) + 5
                c.drawString(eq_x, y, "=")
                c.setStrokeColorRGB(0.65, 0.65, 0.68)
                c.setLineWidth(0.7)
                c.line(eq_x + 9, y - 2, eq_x + 9 + line_len, y - 2)
            c.showPage()

        if with_answers:
            top = _header(c, f"{title} · 参考答案", subtitle, total_pages, total_pages)
            ans_cols = int(params.get("ans_cols", 5))
            col_w = (PAGE_W - 2 * MARGIN_X) / ans_cols
            # 行高按题量自适应：以前写死 24pt，A4 实际可用高度只有 671.9pt，
            # 5 列最多 27 行 = 135 条，第 136 题起会被静默丢掉。现在按题量算，
            # 排不下就直接报错，绝不悄悄截断。
            per_col = max(1, math.ceil(len(problems) / ans_cols))
            row_h_ans = min(24.0, (top - 40) / per_col)
            if row_h_ans < 13.0:
                raise ValueError(
                    f"答案页排不下 {len(problems)} 题（{ans_cols} 列 × {per_col} 行，行高仅 {row_h_ans:.1f}pt）："
                    "请提高 ans_cols，或把题目拆成多页答案，或减少 count。"
                )
            for i, (_expr, ans) in enumerate(problems):
                col = i // per_col
                row = i % per_col
                if col >= ans_cols:  # 理论不可达，留作硬保险
                    raise ValueError(f"答案页溢出：第 {i + 1} 题排不下，将被截断")
                x = MARGIN_X + col * col_w
                y = top - row * row_h_ans
                c.setFont("YH", 10.5)
                c.setFillColorRGB(0.3, 0.3, 0.35)
                c.drawString(x, y, f"{i + 1}. {ans}")
            c.showPage()
        c.save()
        result["files"].append(pdf_path)
        previews = pdf_preview(pdf_path, out_dir / "preview.png", pages=min(2, total_pages))
        if previews:
            result["preview"] = previews[0]
        notify(f"  ✓ PDF：{pdf_path.name}（{total_pages} 页，{len(problems)} 题）")

    if "docx" in formats:
        from docx import Document
        from docx.shared import Cm

        from .docx_util import add_heading, add_note, set_table_borders

        doc = Document()
        doc.sections[0].top_margin = Cm(1.6)
        add_heading(doc, title, 20)
        add_note(doc, subtitle)
        doc.add_paragraph("姓名：____________    用时：______ 分    正确：______ 题")
        # 与 PDF 一致：每个打印页一张表，避免一张 40+ 行的表在 Word 里
        # 从页面中间断开、行列错位
        from docx.enum.table import WD_ROW_HEIGHT_RULE
        from docx.enum.text import WD_ALIGN_PARAGRAPH
        from docx.oxml import OxmlElement
        from docx.oxml.ns import qn
        from docx.shared import Pt

        for p in range(pages):
            chunk = problems[p * problems_per_page: (p + 1) * problems_per_page]
            rows = math.ceil(len(chunk) / cols)
            table = doc.add_table(rows=rows, cols=cols)
            set_table_borders(table)
            for i, (expr, _ans) in enumerate(chunk):
                r, col = divmod(i, cols)
                cell = table.cell(r, col)
                cell.text = f"{p * problems_per_page + i + 1}. {expr} ="
                cell.paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.LEFT
                for para in cell.paragraphs:
                    para.paragraph_format.space_before = Pt(0)
                    para.paragraph_format.space_after = Pt(0)
                    for run in para.runs:
                        run.font.size = Pt(12)
            for row in table.rows:
                row.height = Cm(0.72)
                row.height_rule = WD_ROW_HEIGHT_RULE.EXACTLY
                tr_pr = row._tr.get_or_add_trPr()
                cant = OxmlElement("w:cantSplit")
                tr_pr.append(cant)
            if p < pages - 1 or with_answers:
                doc.add_page_break()
        if with_answers:
            add_heading(doc, "参考答案", 16)
            per_line = 6
            for i in range(0, len(problems), per_line):
                line = "    ".join(
                    f"{j + 1}.{problems[j][1]}" for j in range(i, min(i + per_line, len(problems)))
                )
                doc.add_paragraph(line)
        docx_path = out_dir / f"{stem}.docx"
        doc.save(str(docx_path))
        result["files"].append(docx_path)
        notify(f"  ✓ DOCX：{docx_path.name}")

    return result
