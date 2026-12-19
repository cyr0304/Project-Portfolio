# -*- coding: utf-8 -*-
"""把 collect.mjs 抓到的原始数据算成「下次回访日程」，输出 Excel + 纯文本日报。"""
import json, os, sys, datetime as dt
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass
from collections import defaultdict, Counter
import time
for _i in range(3):
    try:
        from openpyxl import Workbook
        break
    except Exception:
        if _i == 2:
            raise
        time.sleep(1.5)
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CFG = json.load(open(os.path.join(ROOT, "config", "cycles.json"), encoding="utf-8"))
ARG_DATE = sys.argv[1] if len(sys.argv) > 1 else None
OUT = os.path.join(ROOT, "output")
STATE = os.path.join(ROOT, "state")

def d(s):
    return dt.date.fromisoformat(s[:10])

def load(p, default):
    try:
        return json.load(open(p, encoding="utf-8"))
    except Exception:
        return default

def save(p, obj):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    json.dump(obj, open(p, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

raw_files = sorted([f for f in os.listdir(OUT) if f.startswith("raw-") and f.endswith(".json")])
if not raw_files:
    print(json.dumps({"status": "no_data"}, ensure_ascii=False)); sys.exit(1)
if ARG_DATE:
    raw_files = [f for f in raw_files if ARG_DATE in f] or raw_files[-1:]
raw = json.load(open(os.path.join(OUT, raw_files[-1]), encoding="utf-8"))
TODAY = d(raw["date"])
TOMORROW = TODAY + dt.timedelta(days=1)

# ---------- 项目 -> 周期 匹配 ----------
rules = sorted(CFG["rules"], key=lambda r: -max(len(m) for m in r["match"]))
ignore = set(CFG.get("ignoreHints", []))
hints = CFG.get("pendingHints", [])

def match_item(item):
    it = item.strip().strip(".。").strip()
    if not it:
        return None
    for r in rules:
        for m in r["match"]:
            if it == m or m in it:
                return r
    return None

def split_items(s):
    t = (s or "").replace("。", ".").replace("、", ".")
    return [x.strip() for x in t.split(".") if x.strip()]

# ---------- 状态：车 -> 回访计划 ----------
plans = load(os.path.join(STATE, "plans.json"), {})
today_rows, pending_counter = [], Counter()

for rec in raw["records"]:
    t = (rec.get("create_timeCn") or "")[:10]
    if t != raw["date"]:
        continue
    plate = (rec.get("car_no") or rec.get("memberCarNo") or "").split("，")[0].strip()
    for item in split_items(rec.get("item_name")):
        rule = match_item(item)
        if not rule:
            if not any(h in item for h in ignore):
                pending_counter[item] += 1
            continue
        days = int(rule["days"])
        nxt = TODAY + dt.timedelta(days=days)
        today_rows.append({
            "plate": plate, "member": rec.get("name") or "", "mobile": rec.get("mobile") or "",
            "card": rec.get("cardName") or "", "cardNo": rec.get("card_no") or "",
            "time": rec.get("create_timeCn") or "", "item": item, "rule": rule["name"],
            "days": days, "next": nxt.isoformat(), "orderNo": rec.get("orderNo") or "",
            "pay": rec.get("typeCn") or "",
        })
        key = plate
        old = plans.get(key)
        if not old or old["lastDate"] <= raw["date"]:
            if old and old["lastDate"] == raw["date"] and days <= old.get("days", 0):
                old.setdefault("items", [])
                if rule["name"] not in old["items"]:
                    old["items"].append(rule["name"])
                save(os.path.join(STATE, "plans.json"), plans)
                continue
            # 同一天多个项目：按最长周期提醒（用户规则 4）
            same_day = [x for x in today_rows if x["plate"] == plate]
            best = max(same_day, key=lambda x: x["days"]) if same_day else today_rows[-1]
            plans[key] = {
                "plate": plate, "member": best["member"], "mobile": best["mobile"],
                "card": best["card"], "lastDate": raw["date"],
                "items": sorted({x["rule"] for x in same_day}) or [rule["name"]],
                "days": max([x["days"] for x in same_day] or [days]),
                "next": (TODAY + dt.timedelta(days=max([x["days"] for x in same_day] or [days]))).isoformat(),
                "updated": dt.datetime.now().isoformat(timespec="seconds"),
            }
            save(os.path.join(STATE, "plans.json"), plans)

# ---------- 待回访队列 ----------
window = int(CFG.get("reminderWindowDays", 15))
queue = []
for p in plans.values():
    left = (d(p["next"]) - TODAY).days
    if left <= window:
        queue.append({**p, "left": left, "status": "逾期" if left < 0 else ("今天" if left == 0 else "剩余%d天" % left)})
queue.sort(key=lambda x: x["next"])

# ---------- 金卡 / 卡到期 ----------
card_window = int(CFG.get("cardExpireWindowDays", 30))
card_rules = {c["cardName"]: c for c in CFG.get("cardRules", [])}
gold, gold_due = [], []
for c in raw["cards"]:
    if c.get("status") != "0":
        continue
    cr = card_rules.get(c.get("cardName"))
    if not cr:
        continue
    base = c.get("expire_timeCn") or ""
    if not base:
        created = c.get("create_timeCn") or ""
        base = (d(created) + dt.timedelta(days=int(cr["days"]))).isoformat() if created else ""
    if not base:
        continue
    left = (d(base) - TODAY).days
    row = {"plate": c.get("memberCardCarNo") or "", "member": c.get("name") or "", "mobile": c.get("mobile") or "",
           "card": c.get("cardName") or "", "cardNo": c.get("card_no") or "", "created": c.get("create_timeCn") or "",
           "expire": base, "left": left}
    if -60 <= left <= 90:
        gold.append(row)
    if 0 <= left <= card_window:
        gold_due.append(row)
gold.sort(key=lambda x: x["left"])
gold_due.sort(key=lambda x: x["left"])

# ---------- 全量回访台账（每车每项目的最近一次施工 + 下次日期） ----------
LEDGER = os.path.join(STATE, "ledger.json")
ledger = load(LEDGER, {})
kf = lambda plate, rule: plate + "|" + rule

if raw.get("full"):
    ledger = {}
    for rec in raw["records"]:
        t = (rec.get("create_timeCn") or "")[:10]
        if not t:
            continue
        plate = (rec.get("car_no") or rec.get("memberCarNo") or "").split("，")[0].strip()
        if not plate:
            continue
        for item in split_items(rec.get("item_name")):
            rule = match_item(item)
            if not rule:
                continue
            k = kf(plate, rule["name"])
            cur = ledger.get(k)
            if cur and cur["lastDate"] >= t:
                continue
            ledger[k] = {"plate": plate, "rule": rule["name"], "days": int(rule["days"]), "lastDate": t,
                         "next": (d(t) + dt.timedelta(days=int(rule["days"]))).isoformat(),
                         "member": rec.get("name") or "", "card": rec.get("cardName") or "",
                         "cardNo": rec.get("card_no") or ""}
else:
    for r in today_rows:
        k = kf(r["plate"], r["rule"])
        cur = ledger.get(k)
        if cur and cur["lastDate"] >= raw["date"]:
            continue
        ledger[k] = {"plate": r["plate"], "rule": r["rule"], "days": r["days"], "lastDate": raw["date"],
                     "next": r["next"], "member": r["member"], "card": r["card"], "cardNo": r["cardNo"]}
save(LEDGER, ledger)
ledger_rows = sorted(ledger.values(), key=lambda x: x["next"])
for r in ledger_rows:
    r["left"] = (d(r["next"]) - TODAY).days

# ---------- Excel ----------
HEAD = PatternFill("solid", fgColor="1F4E79")
HEAD_FONT = Font(color="FFFFFF", bold=True, size=10, name="微软雅黑")
RED = PatternFill("solid", fgColor="FFC7CE")
YEL = PatternFill("solid", fgColor="FFEB9C")
GRN = PatternFill("solid", fgColor="C6EFCE")
THIN = Border(*[Side(style="thin", color="D9D9D9")] * 4)
BODY = Font(size=10, name="微软雅黑")

wb = Workbook()

def sheet(title, headers, widths):
    ws = wb.create_sheet(title)
    ws.append(headers)
    for i, w in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(i)].width = w
    for c in ws[1]:
        c.fill, c.font, c.alignment = HEAD, HEAD_FONT, Alignment(horizontal="center", vertical="center")
    ws.freeze_panes = "A2"
    ws.row_dimensions[1].height = 22
    return ws

def finish(ws, ncol):
    for row in ws.iter_rows(min_row=2):
        for c in row:
            c.font, c.border = BODY, THIN
            c.alignment = Alignment(vertical="center")
    ws.auto_filter.ref = "A1:%s%d" % (get_column_letter(ncol), max(ws.max_row, 1))

ws1 = sheet("今日施工明细", ["车牌号", "会员", "手机", "卡类型", "卡号", "施工时间", "施工项目", "对应周期规则", "周期(天)", "下次回访日", "订单号"],
            [13, 12, 13, 10, 19, 19, 20, 18, 9, 12, 20])
for r in today_rows:
    ws1.append([r["plate"], r["member"], r["mobile"], r["card"], r["cardNo"], r["time"], r["item"], r["rule"], r["days"], r["next"], r["orderNo"]])
finish(ws1, 11)

ws2 = sheet("待回访提醒", ["状态", "下次回访日", "剩余天数", "车牌号", "会员", "手机", "卡类型", "上次施工日", "关联项目", "采用周期(天)"],
            [10, 12, 9, 13, 12, 13, 10, 12, 34, 12])
for r in queue:
    ws2.append([r["status"], r["next"], r["left"], r["plate"], r["member"], r["mobile"], r["card"], r["lastDate"], "、".join(r["items"]), r["days"]])
    if r["left"] < 0:
        for c in ws2[ws2.max_row]:
            c.fill = RED
    elif r["left"] == 0:
        for c in ws2[ws2.max_row]:
            c.fill = YEL
    elif r["left"] <= 3:
        for c in ws2[ws2.max_row]:
            c.fill = GRN
finish(ws2, 10)

ws3 = sheet("金卡到期", ["状态", "剩余天数", "有效期至", "办卡日期", "车牌号", "会员", "手机", "卡号"],
            [9, 9, 12, 12, 13, 12, 13, 19])
for r in gold:
    status = "已过期" if r["left"] < 0 else ("今天到期" if r["left"] == 0 else "即将到期")
    ws3.append([status, r["left"], r["expire"], r["created"], r["plate"], r["member"], r["mobile"], r["cardNo"]])
    if r["left"] <= 7:
        for c in ws3[ws3.max_row]:
            c.fill = RED
    elif r["left"] <= 30:
        for c in ws3[ws3.max_row]:
            c.fill = YEL
finish(ws3, 8)

ws4 = sheet("待人工确认", ["项目名称（未匹配周期）", "出现次数", "建议"],
            [30, 10, 40])
for name, cnt in pending_counter.most_common():
    ws4.append([name, cnt, "确认回访周期后加进 config/cycles.json"])
finish(ws4, 3)

ws5 = sheet("全量回访台账", ["状态", "下次回访日", "剩余天数", "车牌号", "会员", "卡类型", "项目", "周期(天)", "上次施工日"],
            [9, 12, 9, 13, 12, 10, 16, 9, 12])
for r in ledger_rows:
    st = "逾期" if r["left"] < 0 else ("今天" if r["left"] == 0 else "待回访")
    ws5.append([st, r["next"], r["left"], r["plate"], r["member"], r["card"], r["rule"], r["days"], r["lastDate"]])
    if r["left"] < 0:
        for c in ws5[ws5.max_row]:
            c.fill = RED
    elif r["left"] <= 7:
        for c in ws5[ws5.max_row]:
            c.fill = YEL
finish(ws5, 9)

del wb["Sheet"]
xlsx = os.path.join(OUT, "每日回访日报-%s.xlsx" % raw["date"])
wb.save(xlsx)

# ---------- 文本日报 ----------
overdue = [q for q in queue if q["left"] < 0]
due_today = [q for q in queue if q["left"] == 0]
soon = [q for q in queue if 0 < q["left"] <= 3]
plates_today = sorted({r["plate"] for r in today_rows})
_dates = sorted([(r.get("create_timeCn") or "")[:10] for r in raw["records"] if r.get("create_timeCn")])
last_rec_date = _dates[-1] if _dates else ""
lines = [
    "【每日回访日报】%s" % raw["date"],
    "今日到店订单 %d 单；卡消费记录已生成的日期到 %s；本次扫 %d 张卡 / %d 条历史记录；今天识别出周期项目 %d 项、%d 台车" % (
        raw["orderCount"], last_rec_date or "（无）", raw.get("cardCount", 0), len(raw["records"]), len(today_rows), len(plates_today)),
    "（卡消费记录要等收银结算扣卡才生成，白天抓只能看到已结算的；建议晚上 20:30 再跑一次）",
    "",
]
if overdue:
    lines.append("⚠️ 已逾期未回访（%d 台）：" % len(overdue))
    lines += ["  %s %s 上次%s 应%s（超%d天）·%s" % (q["plate"], q["member"] or "", q["lastDate"], q["next"], -q["left"], "、".join(q["items"])) for q in overdue]
if due_today:
    lines.append("📌 今天该回访（%d 台）：" % len(due_today))
    lines += ["  %s %s %s ·%s" % (q["plate"], q["member"] or "", q["mobile"], "、".join(q["items"])) for q in due_today]
if soon:
    lines.append("🔔 3 天内回访（%d 台）：" % len(soon))
    lines += ["  %s %s %s 前 %s" % (q["plate"], q["member"] or "", q["next"], "、".join(q["items"])) for q in soon]
if gold_due:
    lines.append("💳 金卡 %d 天内到期（%d 张）：" % (card_window, len(gold_due)))
    lines += ["  %s %s 到期%s（剩%d天）" % (g["plate"], g["member"] or "", g["expire"], g["left"]) for g in gold_due[:20]]
expired_cnt = len([g for g in gold if g["left"] < 0])
if expired_cnt:
    lines.append("（另有 %d 张金卡已过期未续，见表格“金卡到期”）" % expired_cnt)
if 4 <= window:
    later = [q for q in queue if 3 < q["left"] <= window]
    if later:
        lines.append("📅 未来 4-%d 天要回访（%d 台）：%s" % (window, len(later), "、".join(q["plate"] for q in later[:12])))
if pending_counter:
    lines.append("❓ 未匹配周期，待确认：%s" % "、".join(list(pending_counter)[:10]))
if ledger_rows:
    from collections import Counter as _C
    per = {}
    for r in ledger_rows:
        g = per.setdefault(r["rule"], {"n": 0, "due": 0, "soon": 0, "days": r["days"]})
        g["n"] += 1
        if r["left"] <= 0:
            g["due"] += 1
        elif r["left"] <= 30:
            g["soon"] += 1
    brk = sorted(per.items(), key=lambda kv: (-(kv[1]["due"] + kv[1]["soon"]), kv[1]["days"]))
    parts = ["%s %d台(已到期%d/30天内%d)" % (k, v["n"], v["due"], v["soon"]) for k, v in brk if v["due"] or v["soon"]]
    if parts:
        lines.append("📊 按项目到期分布：" + "；".join(parts[:10]))
    n30 = len([r for r in ledger_rows if r["left"] <= 30])
    n90 = len([r for r in ledger_rows if 30 < r["left"] <= 90])
    nfar = len([r for r in ledger_rows if r["left"] > 90])
    lines.append("📚 全量台账：%d 台车 / %d 个项目（30天内 %d、31-90天 %d、更远 %d）" % (
        len({r["plate"] for r in ledger_rows}), len(ledger_rows), n30, n90, nfar))
lines += ["", "表格：%s" % xlsx]
text = "\n".join(lines)
open(os.path.join(OUT, "日报-%s.txt" % raw["date"]), "w", encoding="utf-8").write(text)
print(text)
print(json.dumps({"status": "ok", "xlsx": xlsx, "today_rows": len(today_rows), "queue": len(queue),
                  "overdue": len(overdue), "gold_due": len(gold_due), "pending": len(pending_counter)}, ensure_ascii=False))
