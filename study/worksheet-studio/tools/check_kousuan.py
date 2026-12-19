"""口算资料自检：生成≠能卖，这份脚本替 02 做料把硬指标全查一遍。

用法：
    python tools/check_kousuan.py g1-kousuan-20

检查项（任一不过即退出码 1）：
  1. PDF 页数 = 题目页 + 答案页，且每页都能抽出题
  2. 题目编号 1..N 连续，总数 = brief.params.count
  3. 不出现负数、超过 range、进位/退位（除非 brief 明确允许）
  4. 同批不出现重复题
  5. 答案页条数与题目一一对应，且每道答案算得对（PDF 和 DOCX 各查一遍）
  6. DOCX 能正常解析，题目与 PDF 完全一致
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load_brief(slug: str) -> dict:
    p = ROOT / "state" / "warehouse" / slug / "brief.json"
    return json.loads(p.read_text(encoding="utf-8"))


def check(slug: str) -> list[str]:
    import pymupdf

    fails: list[str] = []
    brief = load_brief(slug)
    params = brief.get("params", {}) or {}
    want = int(params.get("count", 0))
    hi = int(params.get("range", 20))
    ops = params.get("ops") or ["+"]
    if isinstance(ops, str):
        ops = list(ops)
    allow_carry = bool(params.get("allow_carry", False))
    allow_borrow = bool(params.get("allow_borrow", False))
    with_answers = bool(params.get("answers", True))

    mat = ROOT / "state" / "warehouse" / slug / "materials"
    pdf_path = mat / f"{params.get('file_stem', '口算练习题')}.pdf"
    docx_path = mat / f"{params.get('file_stem', '口算练习题')}.docx"
    if not pdf_path.exists():
        return [f"缺少 PDF：{pdf_path}"]
    if not docx_path.exists():
        fails.append(f"缺少 DOCX：{docx_path}")

    doc = pymupdf.open(str(pdf_path))
    texts = [doc[i].get_text() for i in range(doc.page_count)]
    doc.close()
    if not all(t.strip() for t in texts):
        fails.append("有空白页")

    prob: list[tuple[str, str, str, str]] = []
    for t in texts[:-1] if with_answers else texts:
        prob.extend(re.findall(r"(\d+)\.\s*(\d+)\s*([+\-])\s*(\d+)\s*=", t))
    if want and len(prob) != want:
        fails.append(f"题目数 {len(prob)} ≠ brief.count {want}")
    nums = [int(x[0]) for x in prob]
    if nums != list(range(1, len(prob) + 1)):
        fails.append("题号不连续（可能有页漏题或被裁掉）")

    seen = set()
    for _n, a, op, b in prob:
        a, b = int(a), int(b)
        key = (a, op, b)
        if key in seen:
            fails.append(f"重复题：{a} {op} {b}")
            break
        seen.add(key)
        if max(a, b) > hi:
            fails.append(f"超出 {hi} 以内：{a} {op} {b}")
            break
        if op not in ops:
            fails.append(f"出现 brief 未允许的运算符：{op}")
            break
        if op == "-" and a < b:
            fails.append(f"负数结果：{a} - {b}")
            break
        if op == "+" and not allow_carry and (a % 10) + (b % 10) >= 10:
            fails.append(f"进位题混入：{a} + {b}")
            break
        if op == "-" and not allow_borrow and (b % 10) > (a % 10):
            fails.append(f"退位题混入：{a} - {b}")
            break

    if with_answers:
        ans = re.findall(r"(\d+)\.\s*(-?\d+)", texts[-1])
        amap = {int(k): int(v) for k, v in ans}
        if len(amap) != len(prob):
            fails.append(f"答案页 {len(amap)} 条 ≠ 题目 {len(prob)} 道（被截断？）")
        if sorted(amap) != list(range(1, len(prob) + 1)):
            fails.append("答案编号不完整")
        for n, a, op, b in prob:
            expect = int(a) + int(b) if op == "+" else int(a) - int(b)
            if amap.get(int(n)) != expect:
                fails.append(f"答案错：第 {n} 题 {a} {op} {b}，PDF 写 {amap.get(int(n))}，应为 {expect}")
                break

    if docx_path.exists():
        try:
            from docx import Document

            d = Document(str(docx_path))
            dprob: list[tuple[str, str, str, str]] = []
            for t in d.tables:
                for row in t.rows:
                    for c in row.cells:
                        m = re.match(r"(\d+)\.\s*(\d+)\s*([+\-])\s*(\d+)\s*=", c.text.strip())
                        if m:
                            dprob.append(m.groups())
            if len(dprob) != len(prob):
                fails.append(f"DOCX 题目 {len(dprob)} 道 ≠ PDF {len(prob)} 道")
            elif [tuple(x) for x in dprob] != [tuple(x) for x in prob]:
                fails.append("DOCX 题目与 PDF 不一致")
            if with_answers:
                dtxt = "\n".join(p.text for p in d.paragraphs)
                dm = {int(k): int(v) for k, v in re.findall(r"(\d+)\.(-?\d+)", dtxt)}
                if len(dm) != len(prob):
                    fails.append(f"DOCX 答案 {len(dm)} 条 ≠ 题目 {len(prob)} 道")
                else:
                    for n, a, op, b in dprob:
                        expect = int(a) + int(b) if op == "+" else int(a) - int(b)
                        if dm.get(int(n)) != expect:
                            fails.append(f"DOCX 答案错：第 {n} 题")
                            break
        except Exception as e:  # noqa: BLE001
            fails.append(f"DOCX 打不开：{e!r}")

    for png in ("preview-1.png", "preview-2.png"):
        if not (mat / png).exists():
            fails.append(f"缺少样张 {png}（03 做图要用）")
    return fails


def main() -> int:
    slug = sys.argv[1] if len(sys.argv) > 1 else "g1-kousuan-20"
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    fails = check(slug)
    if fails:
        print(f"✗ {slug} 自检未通过（{len(fails)} 项）：")
        for f in fails:
            print("  -", f)
        return 1
    print(f"✓ {slug} 自检通过：题数/编号/不重复/不超范围/不进位不退位/答案逐题核对/DOCX 与 PDF 一致/样张齐全")
    return 0


if __name__ == "__main__":
    sys.exit(main())
