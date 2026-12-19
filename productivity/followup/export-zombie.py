# 把「1号洗车/洗车类」与「其他项目」分开，并找出僵尸客户（长期没回店）
# 用法: python export-zombie.py [--days 180] [--date 2026-10-28]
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

DAYS = int(arg("days", 180))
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

WASH = ("洗车",)   # 名称含“洗车”的都算洗车类

cars = {}
for key, r in ledger.items():
    plate = (r.get("plate") or key.split("|")[0] or "").upper()
    rule = r.get("rule") or key.split("|")[-1]
    if not plate:
        continue
    g = cars.setdefault(plate, {"plate": plate, "rules": [], "last": "", "wash": [], "real": []})
    g["rules"].append(rule)
    last = r.get("lastDate") or ""
    if last > g["last"]:
        g["last"] = last
    (g["wash"] if any(w in rule for w in WASH) else g["real"]).append({
        "rule": rule, "last": last, "days": r.get("days"), "next": r.get("next")
    })

HEAD_Z = ["车牌", "车主", "手机", "最后到店", "沉睡(天)", "卡类型", "卡号", "历史项目", "项目数"]
W_Z = [13, 10, 14, 12, 9, 10, 22, 40, 8]
HEAD_O = ["车牌", "车主", "手机", "项目", "上次施工", "周期(天)", "应做日期", "已逾期(天)", "卡类型", "卡号"]
W_O = [13, 10, 14, 22, 12, 9, 12, 11, 10, 22]

def style(ws, widths, ncol):
    for i, w in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(i)].width = w
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="4472C4")
        c.alignment = Alignment(horizontal="center")
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = "%s1:%s%d" % ("A", get_column_letter(ncol), max(ws.max_row, 1))

def info(plate, cardNo=""):
    c = by_cardno.get(cardNo or "") or by_plate.get(plate) or {}
    return c.get("name") or "", c.get("mobile") or "", c.get("cardName") or ""

wb = Workbook()

# ---- 僵尸客户 ----
wash_only, has_real = [], []
for g in cars.values():
    if not g["last"]:
        continue
    try:
        last = dt.date.fromisoformat(g["last"])
    except Exception:
        continue
    sleep = (TODAY - last).days
    if sleep < DAYS:
        continue
    name, mobile, card = info(g["plate"])
    row = [g["plate"], name, mobile, g["last"], sleep, card, "", "、".join(sorted(set(g["rules"]))), len(set(g["rules"]))]
    if g["real"]:
        has_real.append(row)
    else:
        wash_only.append(row)
wash_only.sort(key=lambda r: -r[4])
has_real.sort(key=lambda r: -r[4])

ws1 = wb.active
ws1.title = "僵尸-只做过洗车"
ws1.append(HEAD_Z)
for r in wash_only:
    ws1.append(r)
style(ws1, W_Z, len(HEAD_Z))
ws1.cell(row=len(wash_only) + 3, column=1, value="口径：台账里只有洗车类项目，且最后到店距今 ≥ %d 天；共 %d 台（基准日 %s）" % (DAYS, len(wash_only), today)).font = Font(color="808080")

ws2 = wb.create_sheet("僵尸-有正经项目")
ws2.append(HEAD_Z)
for r in has_real:
    ws2.append(r)
style(ws2, W_Z, len(HEAD_Z))
ws2.cell(row=len(has_real) + 3, column=1, value="口径：做过镀膜/治理等非洗车项目，但已 ≥ %d 天没回店；共 %d 台（这类最值得挽回）" % (DAYS, len(has_real))).font = Font(color="808080")

# ---- 逾期明细：洗车类 vs 其他 ----
wash_rows, other_rows = [], []
for key, r in ledger.items():
    plate = (r.get("plate") or key.split("|")[0] or "").upper()
    rule = r.get("rule") or key.split("|")[-1]
    nxt = r.get("next") or ""
    try:
        nd = dt.date.fromisoformat(nxt)
    except Exception:
        continue
    if nd >= TODAY:
        continue
    name, mobile, card = info(plate, r.get("cardNo") or "")
    rec = [plate, name or r.get("member") or "", mobile, rule, r.get("lastDate") or "", r.get("days") or "", nxt, (TODAY - nd).days, r.get("card") or card, r.get("cardNo") or ""]
    (wash_rows if any(w in rule for w in WASH) else other_rows).append(rec)

wash_rows.sort(key=lambda r: -r[7])
other_rows.sort(key=lambda r: -r[7])

ws3 = wb.create_sheet("洗车类逾期")
ws3.append(HEAD_O)
for r in wash_rows:
    ws3.append(r)
style(ws3, W_O, len(HEAD_O))
ws3.cell(row=len(wash_rows) + 3, column=1, value="1号洗车/示例洗车/全年免费快速洗车 等常规洗车，共 %d 条（属常态，不必逐条回访）" % len(wash_rows)).font = Font(color="808080")

ws4 = wb.create_sheet("其他项目逾期")
ws4.append(HEAD_O)
for r in other_rows:
    ws4.append(r)
style(ws4, W_O, len(HEAD_O))
ws4.cell(row=len(other_rows) + 3, column=1, value="镀膜/治理/涂层等，共 %d 条（真正能打电话的）" % len(other_rows)).font = Font(color="808080")

path = os.path.join(OUT, "客户分层-%s.xlsx" % today)
wb.save(path)
print("SAVED " + path)
print("僵尸-只洗车 %d 台 / 僵尸-有项目 %d 台 / 洗车逾期 %d 条 / 其他逾期 %d 条" % (len(wash_only), len(has_real), len(wash_rows), len(other_rows)))
