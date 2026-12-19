# 导出全部逾期档案（项目级）为 xlsx
# 用法: python export-overdue.py [--date 2026-10-28]
import json, os, sys, glob, datetime as dt
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, PatternFill
from openpyxl.utils import get_column_letter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "output")
STATE = os.path.join(ROOT, "state")

args = sys.argv[1:]
def arg(k, d=None):
    return args[args.index("--" + k) + 1] if "--" + k in args else d

def load(p, dflt=None):
    try:
        with open(p, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return dflt

ledger = load(os.path.join(STATE, "ledger.json"), {})
raws = sorted(glob.glob(os.path.join(OUT, "raw-*.json")))
raw = load(raws[-1], {}) if raws else {}
cards = raw.get("cards", [])

today = arg("date") or (raw.get("date") or dt.date.today().isoformat())
TODAY = dt.date.fromisoformat(today)

by_plate, by_cardno = {}, {}
for c in cards:
    for pl in str(c.get("memberCardCarNo") or c.get("car_no") or "").split("，"):
        pl = pl.strip().upper()
        if pl and pl not in by_plate:
            by_plate[pl] = c
    if c.get("card_no"):
        by_cardno[c["card_no"]] = c

rows = []
for key, r in ledger.items():
    nxt = r.get("next") or ""
    try:
        nd = dt.date.fromisoformat(nxt)
    except Exception:
        continue
    if nd >= TODAY:
        continue
    c = by_cardno.get(r.get("cardNo") or "") or by_plate.get(str(r.get("plate", "")).upper()) or {}
    rows.append({
        "plate": r.get("plate") or key.split("|")[0],
        "member": r.get("member") or c.get("name") or "",
        "mobile": c.get("mobile") or "",
        "rule": r.get("rule") or key.split("|")[-1],
        "last": r.get("lastDate") or "",
        "days": r.get("days") or "",
        "next": nxt,
        "over": (TODAY - nd).days,
        "card": r.get("card") or c.get("cardName") or "",
        "cardNo": r.get("cardNo") or c.get("card_no") or "",
    })

rows.sort(key=lambda r: (-r["over"], r["plate"]))

wb = Workbook()
HEAD = ["车牌", "车主", "手机", "项目", "上次施工", "周期(天)", "应做日期", "已逾期(天)", "卡类型", "卡号"]
WIDTH = [13, 10, 14, 22, 12, 9, 12, 11, 10, 22]

def sheet(ws, title_rows, data, note=""):
    ws.append(HEAD)
    for i, w in enumerate(WIDTH, 1):
        ws.column_dimensions[get_column_letter(i)].width = w
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="4472C4")
        c.alignment = Alignment(horizontal="center")
    for r in data:
        ws.append([r["plate"], r["member"], r["mobile"], r["rule"], r["last"], r["days"], r["next"], r["over"], r["card"], r["cardNo"]])
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = "A1:J%d" % (len(data) + 1)
    if note:
        ws.cell(row=len(data) + 3, column=1, value=note).font = Font(color="808080")

ws1 = wb.active
ws1.title = "逾期总表"
sheet(ws1, None, rows, "共 %d 条逾期项目，统计基准日 %s" % (len(rows), today))

# 按项目统计
ws2 = wb.create_sheet("按项目统计")
stat = {}
for r in rows:
    s = stat.setdefault(r["rule"], {"n": 0, "cars": set(), "maxOver": 0, "days": r["days"]})
    s["n"] += 1
    s["cars"].add(r["plate"])
    s["maxOver"] = max(s["maxOver"], r["over"])
ws2.append(["项目", "逾期条数", "涉及车辆", "最长逾期(天)", "周期(天)"])
for c in ws2[1]:
    c.font = Font(bold=True, color="FFFFFF")
    c.fill = PatternFill("solid", fgColor="4472C4")
for name, s in sorted(stat.items(), key=lambda kv: -kv[1]["n"]):
    ws2.append([name, s["n"], len(s["cars"]), s["maxOver"], s["days"]])
for i, w in enumerate([24, 10, 10, 14, 10], 1):
    ws2.column_dimensions[get_column_letter(i)].width = w
ws2.freeze_panes = "A2"

# 只保留 60 天以上的项目（噪音少的可行动清单）
ws3 = wb.create_sheet("60天以上项目")
big = [r for r in rows if isinstance(r["days"], int) and r["days"] >= 60]
sheet(ws3, None, big, "只含周期 >= 60 天的项目，共 %d 条（1号洗车 15 天这类常规洗车已排除）" % len(big))

path = os.path.join(OUT, "逾期档案-%s.xlsx" % today)
wb.save(path)
print("SAVED " + path)
print("总逾期 %d 条，涉及 %d 台车，其中 60 天以上 %d 条" % (len(rows), len(set(r["plate"] for r in rows)), len(big)))
