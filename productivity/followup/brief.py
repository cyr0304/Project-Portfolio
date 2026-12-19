# -*- coding: utf-8 -*-
"""每天早上要的那一份：今天该回访的车 + 金卡到期。用法: python brief.py [--on 2026-11-10] [--pick]"""
import glob, json, os, sys, datetime as dt
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "output")
STATE = os.path.join(ROOT, "state")

def d(s): return dt.date.fromisoformat(str(s)[:10])
def load(p, default=None):
    try: return json.load(open(p, encoding="utf-8"))
    except Exception: return default

ledger = load(os.path.join(STATE, "ledger.json"), {})
rows = list(ledger.values())
raws = sorted(glob.glob(os.path.join(OUT, "raw-*.json")))
raw = load(raws[-1], {}) if raws else {}
cards = raw.get("cards", [])
TODAY = d(raw.get("date") or dt.date.today().isoformat())

# 车牌/卡号 -> 卡信息（补手机号、车主）
by_plate, by_cardno = {}, {}
for c in cards:
    for pl in str(c.get("memberCardCarNo") or c.get("car_no") or "").split("，"):
        pl = pl.strip().upper()
        if pl and pl not in by_plate:
            by_plate[pl] = c
    if c.get("card_no"):
        by_cardno[c["card_no"]] = c

def info(r):
    c = by_cardno.get(r.get("cardNo") or "") or by_plate.get(str(r["plate"]).upper()) or {}
    return {"member": r.get("member") or c.get("name") or "", "mobile": c.get("mobile") or "",
            "card": r.get("card") or c.get("cardName") or ""}

def pick_date():
    cand = {}
    for r in rows:
        n = d(r["next"])
        if TODAY <= n <= TODAY + dt.timedelta(days=90):
            cand[n] = cand.get(n, 0) + 1
    for k, v in sorted(cand.items(), key=lambda kv: -kv[1])[:8]:
        print(k.isoformat(), v, "条到期")

args = sys.argv[1:]
if "--pick" in args:
    pick_date(); sys.exit(0)
D = d(args[args.index("--on") + 1]) if "--on" in args else TODAY

# 今天到期：按车聚合（同一天多个项目取最长周期，符合“按最长提醒”的规则）
due_rows = [r for r in rows if r["next"] == D.isoformat()]
cars = {}
for r in due_rows:
    key = r["plate"]
    g = cars.setdefault(key, {"plate": key, "items": [], "maxDays": 0, "lastDate": r["lastDate"]})
    g["items"].append(r["rule"])
    g["maxDays"] = max(g["maxDays"], r["days"])
    if r["lastDate"] > g["lastDate"]:
        g["lastDate"] = r["lastDate"]
today_due = sorted(cars.values(), key=lambda g: -g["maxDays"])
for g in today_due:
    g.update(info({"plate": g["plate"], "member": "", "cardNo": ""}))

# 逾期：只保留最近 90 天内到期的（再早的是沉睡客户，单独计数）
overdue, mid, dead = [], [], 0
for r in rows:
    left = (D - d(r["next"])).days
    if left <= 0:
        continue
    if left <= 7:
        overdue.append({**r, "over": left})
    elif left <= 90:
        mid.append(r)
    else:
        dead += 1
overdue.sort(key=lambda r: -r["days"])
from collections import Counter
midc = Counter(r["rule"] for r in mid)

# 近 3 天将到期
soon = sorted([r for r in rows if D < d(r["next"]) <= D + dt.timedelta(days=3)], key=lambda r: r["next"])

# 金卡：30 天内到期 + 90 天内刚过期（可挽回），更早的只计数
gold_due, gold_lost, gold_dead = [], [], 0
for c in cards:
    if c.get("status") != "0" or c.get("cardName") != "金卡":
        continue
    exp = c.get("expire_timeCn") or ""
    if not exp:
        cre = c.get("create_timeCn") or ""
        exp = (d(cre) + dt.timedelta(days=365)).isoformat() if cre else ""
    if not exp:
        continue
    left = (d(exp) - D).days
    row = {"plate": c.get("memberCardCarNo") or "", "member": c.get("name") or "", "mobile": c.get("mobile") or "",
           "cardNo": c.get("card_no") or "", "expire": exp, "created": c.get("create_timeCn") or "", "left": left}
    if 0 <= left <= 30:
        gold_due.append(row)
    elif -90 <= left < 0:
        gold_lost.append(row)
    elif left < -90:
        gold_dead += 1
gold_due.sort(key=lambda x: x["left"])
gold_lost.sort(key=lambda x: -x["left"])

# ---- 文本晨报 ----
L = ["【今日回访晨报】%s  周%s" % (D.isoformat(), "一二三四五六日"[D.weekday()]), ""]
if today_due:
    L.append("■ 今天该回访：%d 台" % len(today_due))
    for g in today_due:
        L.append("  · %s %s %s ｜ %s（上次 %s，按 %d 天）" % (
            g["plate"], g["member"], g["mobile"], "、".join(g["items"]), g["lastDate"], g["maxDays"]))
else:
    L.append("■ 今天该回访：0 台")
L.append("")
if overdue:
    L.append("■ 近 7 天已逾期（马上追）：%d 台" % len(overdue))
    for r in overdue[:15]:
        i = info(r)
        L.append("  · %s %s %s ｜ %s（应 %s，超 %d 天）" % (r["plate"], i["member"], i["mobile"], r["rule"], r["next"], r["over"]))
    if len(overdue) > 15:
        L.append("  … 其余 %d 台见表格" % (len(overdue) - 15))
    L.append("")
if mid:
    L.append("■ 逾期 8-90 天：%d 台（%s）" % (len(mid), "；".join("%s %d" % (k, v) for k, v in midc.most_common(6))))
    L.append("")
if soon:
    L.append("■ 未来 3 天将到期：%d 台（可提前约）" % len(soon))
    for r in soon[:10]:
        i = info(r)
        L.append("  · %s %s %s ｜ %s（%s）" % (r["plate"], i["member"], i["mobile"], r["rule"], r["next"]))
    L.append("")
if gold_due:
    L.append("■ 金卡 30 天内到期：%d 张" % len(gold_due))
    for g in gold_due:
        L.append("  · %s %s %s ｜ 到期 %s（剩 %d 天）" % (g["plate"], g["member"], g["mobile"], g["expire"], g["left"]))
    L.append("")
else:
    L.append("■ 金卡 30 天内到期：0 张")
    L.append("")
if gold_lost:
    L.append("■ 金卡已过期 90 天内（可挽回）：%d 张" % len(gold_lost))
    for g in gold_lost[:10]:
        L.append("  · %s %s %s ｜ 到期 %s（过期 %d 天）" % (g["plate"], g["member"], g["mobile"], g["expire"], -g["left"]))
    if len(gold_lost) > 10:
        L.append("  … 其余 %d 张见表格" % (len(gold_lost) - 10))
    L.append("")
L.append("（另有较早的沉睡记录：回访超 90 天 %d 条、金卡过期超 90 天 %d 张，不列入晨报）" % (dead, gold_dead))
text = "\n".join(L)
os.makedirs(OUT, exist_ok=True)
open(os.path.join(OUT, "晨报-%s.txt" % D.isoformat()), "w", encoding="utf-8").write(text)
print(text)

# ---- Excel ----
HEAD = PatternFill("solid", fgColor="1F4E79"); HF = Font(color="FFFFFF", bold=True, size=10, name="微软雅黑")
RED = PatternFill("solid", fgColor="FFC7CE"); YEL = PatternFill("solid", fgColor="FFEB9C"); GRN = PatternFill("solid", fgColor="C6EFCE")
BODY = Font(size=10, name="微软雅黑"); THIN = Border(*[Side(style="thin", color="D9D9D9")] * 4)
wb = Workbook()

def sheet(t, hs, ws_):
    s = wb.create_sheet(t); s.append(hs)
    for i, w in enumerate(ws_, 1): s.column_dimensions[get_column_letter(i)].width = w
    for c in s[1]: c.fill, c.font, c.alignment = HEAD, HF, Alignment(horizontal="center", vertical="center")
    s.freeze_panes = "A2"; return s

def fin(s, n):
    for row in s.iter_rows(min_row=2):
        for c in row: c.font, c.border, c.alignment = BODY, THIN, Alignment(vertical="center")
    s.auto_filter.ref = "A1:%s%d" % (get_column_letter(n), max(s.max_row, 1))

s1 = sheet("今天该回访", ["电话清单", "车牌号", "车主", "手机", "项目", "上次施工", "采用周期(天)"], [8, 14, 12, 14, 26, 12, 12])
for i, g in enumerate(today_due, 1):
    s1.append([i, g["plate"], g["member"], g["mobile"], "、".join(g["items"]), g["lastDate"], g["maxDays"]])
fin(s1, 7)

s2 = sheet("近7天已逾期", ["车牌号", "车主", "手机", "项目", "周期(天)", "应回访日", "超期(天)"], [14, 12, 14, 20, 10, 12, 10])
for r in overdue:
    i = info(r)
    s2.append([r["plate"], i["member"], i["mobile"], r["rule"], r["days"], r["next"], r["over"]])
fin(s2, 7)

s3 = sheet("金卡30天内到期", ["剩余天数", "到期日", "车牌号", "车主", "手机", "卡号", "办卡日期"], [9, 12, 16, 12, 14, 19, 12])
for g in gold_due:
    s3.append([g["left"], g["expire"], g["plate"], g["member"], g["mobile"], g["cardNo"], g["created"]])
    if g["left"] <= 7:
        for c in s3[s3.max_row]: c.fill = RED
fin(s3, 7)

s4 = sheet("金卡已过期90天内", ["过期天数", "到期日", "车牌号", "车主", "手机", "卡号"], [10, 12, 16, 12, 14, 19])
for g in gold_lost:
    s4.append([-g["left"], g["expire"], g["plate"], g["member"], g["mobile"], g["cardNo"]])
fin(s4, 6)

s5 = sheet("近3天将到期", ["日期", "车牌号", "车主", "手机", "项目", "周期(天)"], [12, 14, 12, 14, 20, 10])
for r in soon:
    i = info(r)
    s5.append([r["next"], r["plate"], i["member"], i["mobile"], r["rule"], r["days"]])
fin(s5, 6)

del wb["Sheet"]
xlsx = os.path.join(OUT, "回访晨报-%s.xlsx" % D.isoformat())
wb.save(xlsx)
print("\n表格：%s" % xlsx)
