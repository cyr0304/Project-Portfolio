from __future__ import annotations

import json
from dataclasses import asdict
from datetime import date

from .config import Config
from .rules import Rule, rule_index
from .storage import issue, latest_decision, rows
from .util import digest, next_date, normalized, parse_date, parse_updated, text


def normalize_record(values: dict, cfg: Config) -> dict:
    result = {k: text(values.get(k)) for k in cfg.values["field_map"]}
    result["plate"] = normalized(result["plate"]).upper()
    try:
        result["service_date"] = parse_date(values.get("service_date"), cfg.timezone).isoformat()
    except (ValueError, OverflowError) as exc:
        result["service_date"] = ""
        result["_date_error"] = str(exc)
    try:
        result["updated_at"] = parse_updated(values.get("updated_at"), cfg.timezone)
    except (ValueError, OverflowError) as exc:
        result["updated_at"] = ""
        result["_update_error"] = str(exc)
    return result


def import_rows(db, cfg, file_id, sha, mapped, run_id, now):
    new, updated = 0, 0
    for row in mapped:
        n = normalize_record(row["values"], cfg)
        namespace = cfg.values["source"]["namespace"]
        strong = bool(n["order_id"] and n["line_id"])
        key = digest([namespace, n["order_id"], n["line_id"]]) if strong else digest([namespace, sha, row["sheet"], row["row"]])
        signature = digest([namespace, n["order_id"], n["customer_id"], n["plate"], n["vehicle_id"],
                            n["service_date"], normalized(n["project"])])
        ph = digest(n)
        old = db.execute("SELECT r.*,v.normalized_json FROM records r JOIN revisions v ON v.id=r.current_revision WHERE r.record_key=?", (key,)).fetchone()
        db.execute("""INSERT OR IGNORE INTO revisions(record_key,payload_hash,normalized_json,raw_json,
                   file_id,sheet,row_number,run_id,observed_at) VALUES(?,?,?,?,?,?,?,?,?)""",
                   (key, ph, json.dumps(n, ensure_ascii=False), json.dumps(row["raw"], ensure_ascii=False, default=str),
                    file_id, row["sheet"], row["row"], run_id, now))
        revision_id = db.execute("SELECT id FROM revisions WHERE record_key=? AND payload_hash=?", (key, ph)).fetchone()[0]
        if old is None:
            db.execute("INSERT INTO records(record_key,current_revision,identity_quality,signature,updated_run) VALUES(?,?,?,?,?)",
                       (key, revision_id, "strong" if strong else "weak", signature, run_id))
            new += 1
        elif old["current_revision"] != revision_id:
            previous = json.loads(old["normalized_json"])
            ot, nt = previous.get("updated_at", ""), n.get("updated_at", "")
            if ot and nt and nt < ot:
                issue(db, run_id, digest(["stale", key, revision_id]), "旧版本被忽略",
                      "同一明细的更新时间早于已保存版本；保留当前版本，原文已留档", key)
            else:
                conflict = not (ot and nt and nt > ot)
                db.execute("UPDATE records SET current_revision=?,signature=?,conflict=?,updated_run=? WHERE record_key=?",
                           (revision_id, signature, int(conflict), run_id, key))
                updated += 1
        db.execute("INSERT OR REPLACE INTO file_rows(file_id,sheet,row_number,record_key,revision_id) VALUES(?,?,?,?,?)",
                   (file_id, row["sheet"], row["row"], key, revision_id))
    return new, updated


def vehicle_key(db, n, namespace):
    aliases = []
    if n["vehicle_id"]:
        aliases.append(namespace + ":id:" + n["vehicle_id"])
    if n["plate"]:
        aliases.append(namespace + ":plate:" + n["plate"])
    if not aliases:
        return "", "缺少车牌号和车辆唯一编号"
    known = {r[0] for alias in aliases for r in db.execute("SELECT vehicle_key FROM vehicle_aliases WHERE alias=?", (alias,))}
    if len(known) > 1:
        return "", "车辆编号与车牌对应的历史车辆不一致，需人工核对"
    key = next(iter(known)) if known else aliases[0]
    # Do not attach a second immutable vehicle ID to a plate already owned by another ID.
    old_ids = {r[0] for r in db.execute("SELECT alias FROM vehicle_aliases WHERE vehicle_key=? AND alias LIKE ?", (key, namespace + ":id:%"))}
    if n["vehicle_id"] and old_ids and aliases[0] not in old_ids:
        return "", "同一车牌出现不同车辆唯一编号，可能换牌或更换车辆，需人工核对"
    for alias in aliases:
        db.execute("INSERT OR IGNORE INTO vehicle_aliases(alias,vehicle_key) VALUES(?,?)", (alias, key))
    return key, ""


def recalculate(db, cfg: Config, rules: list[Rule], version: str, run_id: int, today: date, now: str):
    before = {(r["vehicle_key"], r["project"]): r["cycle_key"] for r in db.execute("SELECT cycle_key,vehicle_key,project FROM cycles WHERE active=1")}
    old_history = {r["record_key"]: r["first_run"] for r in db.execute("SELECT record_key,first_run FROM history")}
    db.execute("DELETE FROM history")
    db.execute("UPDATE cycles SET active=0 WHERE active=1")
    # Derived row issues are re-evaluated every run; file errors and revision conflicts keep their own audit.
    db.execute("UPDATE exceptions SET active=0,resolved_at=? WHERE exception_key LIKE 'record:%' OR exception_key LIKE 'config:%'", (now,))
    policy = cfg.values["business"]
    if not policy["confirmed"]:
        issue(db, run_id, "config:business", "业务规则尚未确认", "请店长确认有效交易、退款处理与项目周期后设置 business.confirmed=true")
    if not any(r.enabled for r in rules):
        issue(db, run_id, "config:rules", "周期规则尚未配置", "项目规则中没有启用的项目；测试示例默认关闭")
    index = rule_index(rules)
    valid_count = 0
    blocked_groups = {}
    records = rows(db, """SELECT r.*,v.normalized_json,v.file_id,v.sheet,v.row_number,v.run_id AS revision_run,
                   f.name AS file_name FROM records r JOIN revisions v ON v.id=r.current_revision
                   LEFT JOIN files f ON f.id=v.file_id ORDER BY v.id""")
    for record in records:
        n = json.loads(record["normalized_json"])
        key, rid = record["record_key"], record["current_revision"]
        decision = latest_decision(db, key, rid)
        action = decision["action"] if decision else ""
        hard, review = [], []
        rule = index.get(normalized(n["project"]))
        if not n["customer_id"]:
            hard.append(("缺少关键字段", "缺少客户标识"))
        vk, ve = vehicle_key(db, n, cfg.values["source"]["namespace"])
        if ve:
            hard.append(("缺少或冲突的车辆标识", ve))
        if not n["service_date"]:
            hard.append(("施工日期异常", n.get("_date_error", "缺少施工日期")))
        elif date.fromisoformat(n["service_date"]) > today:
            hard.append(("施工日期异常", "施工日期晚于门店本地今天；预约不能作为已完成施工"))
        if not n["project"]:
            hard.append(("缺少关键字段", "缺少项目名称"))
        elif rule is None:
            hard.append(("未知项目", f"未配置项目或别名：{n['project']}"))
        elif not rule.enabled:
            hard.append(("周期规则尚未配置", f"项目 {rule.name} 未启用"))
        if not policy["confirmed"]:
            hard.append(("业务规则尚未确认", "配置尚未由门店确认"))
        if n.get("_update_error"):
            review.append(("更新时间异常", "记录更新时间无法解析，需人工核对记录版本"))
        invalid = n["status"] in policy["invalid_statuses"]
        if not invalid and n["status"] not in policy["valid_statuses"]:
            review.append(("交易状态异常", f"未确认的交易状态：{n['status'] or '空值'}"))
        refund_excluded = (n["refund"] in policy["full_refund_statuses"] and policy["full_refund_action"] == "exclude")
        if not invalid and not refund_excluded and n["refund"] not in policy["no_refund_statuses"]:
            review.append(("退款待核对", f"退款/冲销状态：{n['refund'] or '空值'}；请核对施工是否仍有效"))
        if record["identity_quality"] == "weak":
            count = db.execute("SELECT COUNT(*) FROM records WHERE signature=?", (record["signature"],)).fetchone()[0]
            review.append(("可能重复的订单", f"缺少可靠订单号+明细号；保留每个原始行，类似记录 {count} 条，逐条确认"))
        if record["conflict"]:
            review.append(("交易版本冲突", "同一订单明细发生变更，但缺少可排序的更新时间；请查阅原始版本后确认当前候选版本"))
        if invalid or refund_excluded or action == "exclude":
            disposition = "excluded"
            hard, review = [], []
        elif hard or (review and action != "include"):
            disposition = "review"
        else:
            disposition = "valid"
            review = []
        issues = hard + review
        db.execute("UPDATE records SET disposition=?,issues_json=? WHERE record_key=?",
                   (disposition, json.dumps(issues, ensure_ascii=False), key))
        for kind, detail in issues:
            issue(db, run_id, "record:" + digest([key, kind]), kind, detail, key)
        if disposition != "valid":
            if disposition == "review" and vk and rule and rule.enabled:
                group = (vk, rule.name)
                dt = n["service_date"]
                previous_block = blocked_groups.get(group)
                # An uncertain newer service must not cause reminders based on older history.
                if group not in blocked_groups or not dt or (previous_block and dt > previous_block):
                    blocked_groups[group] = dt
            continue
        try:
            due = next_date(date.fromisoformat(n["service_date"]), rule.mode, rule.interval)
        except (ValueError, OverflowError):
            db.execute("UPDATE records SET disposition='review' WHERE record_key=?", (key,))
            issue(db, run_id, "record:" + digest([key, "计算异常"]), "周期计算异常", "计算日期超出有效范围，请检查日期和周期", key)
            continue
        valid_count += 1
        first = old_history.get(key, run_id)
        source = f"{record['file_name']} / {record['sheet']} / 行{record['row_number']}"
        db.execute("""INSERT INTO history(record_key,revision_id,customer_id,vehicle_key,plate,vehicle_id,project,
                service_date,due_date,mode,interval,lead_days,rule_version,source,first_run,updated_run)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                   (key, rid, n["customer_id"], vk, n["plate"], n["vehicle_id"], rule.name, n["service_date"], due.isoformat(),
                    rule.mode, rule.interval, rule.lead_days, version, source, first, run_id))
    latest = {}
    for h in rows(db, "SELECT * FROM history ORDER BY service_date DESC,revision_id DESC"):
        group = (h["vehicle_key"], h["project"])
        if group not in latest:
            latest[group] = h
    after = {}
    for h in latest.values():
        block = blocked_groups.get((h["vehicle_key"], h["project"]))
        if block is not None and (not block or block >= h["service_date"]):
            continue
        ck = digest([h["vehicle_key"], h["project"], h["record_key"], h["service_date"], h["due_date"]])
        after[(h["vehicle_key"], h["project"])] = ck
        db.execute("""INSERT INTO cycles(cycle_key,vehicle_key,project,base_record,revision_id,customer_id,plate,vehicle_id,
            service_date,due_date,mode,interval,lead_days,rule_version,source,active) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)
            ON CONFLICT(cycle_key) DO UPDATE SET active=1,revision_id=excluded.revision_id,customer_id=excluded.customer_id,
            plate=excluded.plate,vehicle_id=excluded.vehicle_id,mode=excluded.mode,interval=excluded.interval,
            lead_days=excluded.lead_days,rule_version=excluded.rule_version,source=excluded.source""",
                   (ck, h["vehicle_key"], h["project"], h["record_key"], h["revision_id"], h["customer_id"], h["plate"],
                    h["vehicle_id"], h["service_date"], h["due_date"], h["mode"], h["interval"], h["lead_days"], version, h["source"]))
    return valid_count, sum(before.get(group) != after.get(group) for group in before.keys() | after.keys())
