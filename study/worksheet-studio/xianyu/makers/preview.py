from __future__ import annotations

from pathlib import Path

from . import fonts


def pdf_preview(pdf_path: Path, out_png: Path, pages: int = 1, zoom: float = 2.0) -> list[Path]:
    """把 PDF 前几页渲染成 PNG，供详情图/样张使用。"""
    pymupdf = None
    for name in ("pymupdf", "fitz"):
        try:
            pymupdf = __import__(name)
            break
        except ImportError:
            continue
    if pymupdf is None:
        return []
    out_png.parent.mkdir(parents=True, exist_ok=True)
    doc = pymupdf.open(str(pdf_path))
    outs: list[Path] = []
    matrix = pymupdf.Matrix(zoom, zoom)
    for idx in range(min(pages, doc.page_count)):
        page = doc[idx]
        pix = page.get_pixmap(matrix=matrix, alpha=False)
        target = out_png if pages == 1 else out_png.with_name(f"{out_png.stem}-{idx + 1}.png")
        pix.save(str(target))
        outs.append(target)
    doc.close()
    return outs
