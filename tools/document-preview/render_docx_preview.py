# -*- coding: utf-8 -*-
"""Render the DOCX-converted PDF to PNG and measure content fill ratio."""
import os
from PIL import Image
import pymupdf

BASE = os.path.dirname(os.path.abspath(__file__))
pdf = os.path.join(BASE, "preview_out", "example.pdf")
doc = pymupdf.open(pdf)
print("pages:", len(doc))
for i, page in enumerate(doc):
    pix = page.get_pixmap(matrix=pymupdf.Matrix(2, 2))
    out = os.path.join(BASE, "preview_docx_p%d.png" % (i + 1))
    pix.save(out)
    im = Image.open(out).convert("L")
    w, h = im.size
    px = im.load()
    top = bottom = None
    for y in range(h):
        row_has = False
        for x in range(0, w, 4):
            if px[x, y] < 245:
                row_has = True
                break
        if row_has:
            if top is None:
                top = y
            bottom = y
    print("saved:", out, w, "x", h)
    print("content top=%d bottom=%d -> fill=%.1f%% bottom_blank=%.2fcm" % (
        top, bottom, 100.0 * bottom / h, (h - bottom) / h * 29.7))
