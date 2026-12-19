from __future__ import annotations

import json
import logging
from logging.handlers import RotatingFileHandler
from datetime import date
from pathlib import Path

from .config import load_config
from .engine import import_rows, recalculate
from .notify import dispatch
from .reports import generate_report
from .rules import load_rules
from .sources import FileAdapter
from .storage import connect, issue
from .tabular import map_rows, read_tables
from .util import atomic_bytes, digest, local_now, project_lock


def logger_for(folder: Path):
    log = logging.getLogger("car_care_reminder." + digest(str(folder)))
    log.setLevel(logging.INFO)
    if not log.handlers:
        handler = RotatingFileHandler(folder / "daily.log", maxBytes=2_000_000, backupCount=5, encoding="utf-8")
        handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
        log.addHandler(handler)
    return log


def record_fatal_failure(root: Path, error: str, notifier=None):
    """Config/DB startup errors still produce a clearly failed report, without touching the DB."""
    import io
    from openpyxl import Workbook
    from .notify import WindowsNotifier
    from .reports import write_sheet
    now = local_now("Asia/Shanghai")
    for folder in ("reports", "logs", "data"):
        (root / folder).mkdir(parents=True, exist_ok=True)
    logger_for(root / "logs").error("Startup failed: %s", error)
    wb = Workbook()
    wb.remove(wb.active)
    write_sheet(wb, "运行失败", ["项目", "结果"], [
        ["状态", "本次数据未成功更新；未执行施工重算"], ["错误", error],
        ["说明", "本文件只记录启动错误，不包含本次有效消费数据。请勿将旧名单当作已更新结果。"],
        ["生成时间（Asia/Shanghai）", now.replace(tzinfo=None)]], [34, 110])
    buffer = io.BytesIO()
    wb.save(buffer)
    report = root / "reports" / f"运行失败_{now:%Y-%m-%d_%H%M%S_%f}.xlsx"
    atomic_bytes(report, buffer.getvalue())
    result = {"status": "failed", "read_success": False, "report": str(report.resolve()), "exit_code": 1, "error": error}
    atomic_bytes(root / "reports/latest.json", json.dumps(result, ensure_ascii=False, indent=2).encode())
    sentinel = root / "data" / f"fatal_notice_{now.date().isoformat()}.json"
    previous = json.loads(sentinel.read_text(encoding="utf-8")) if sentinel.exists() else {}
    if previous.get("status") not in ("prepared", "submitted", "uncertain"):
        atomic_bytes(sentinel, json.dumps({"status": "prepared", "at": now.isoformat()}).encode())
        status, detail = (notifier or WindowsNotifier(root)).send("周期施工任务失败：本次数据未成功更新", "配置或数据库启动失败。请查看 logs/daily.log 和最新失败报告。")
        atomic_bytes(sentinel, json.dumps({"status": status, "detail": detail, "at": now.isoformat()}, ensure_ascii=False).encode())
    return result


def run(root: Path, *, today: date | None = None, notifier=None, demo=False, adapter=None) -> dict:
    cfg = load_config(root)
    with project_lock(cfg.path("database").parent / "task.lock"):
        return _run_locked(cfg, today=today, notifier=notifier, demo=demo, adapter=adapter)


def _run_locked(cfg, *, today=None, notifier=None, demo=False, adapter=None):
    now_dt = local_now(cfg.timezone)
    now = now_dt.isoformat(timespec="seconds")
    today = today or now_dt.date()
    log = logger_for(cfg.path("logs"))
    db = connect(cfg.path("database"))
    interrupted = db.execute("UPDATE runs SET status='interrupted',finished_at=?,error='上次任务中断，已保留已提交数据' WHERE status='running'", (now,)).rowcount
    uncertain = db.execute("UPDATE reminders SET status='uncertain',error='程序在提交通知期间中断；为避免重复不会自动重发' WHERE status='prepared'").rowcount
    db.execute("UPDATE notification_attempts SET status='uncertain' WHERE status='prepared'")
    cur = db.execute("INSERT INTO runs(started_at,as_of) VALUES(?,?)", (now, today.isoformat()))
    run_id = cur.lastrowid
    if interrupted or uncertain:
        issue(db, run_id, "recovery:" + str(run_id), "中断恢复", f"恢复 {interrupted} 个中断任务；{uncertain} 条通知状态待人工核对。已提交的文件无需重导")
    db.commit()
    log.info("run=%s start local_date=%s", run_id, today)
    summary, report, data_ok, failure = {}, None, True, ""
    new, updated, imported, skipped, valid, changed = 0, 0, 0, 0, 0, 0
    source_messages = []
    try:
        rules, rule_hash = load_rules(cfg.path("rules"))
        policy = cfg.values["business"]
        version = digest([rule_hash, policy])
        from dataclasses import asdict
        db.execute("INSERT OR IGNORE INTO rule_versions(version,rules_json,policy_json,created_at) VALUES(?,?,?,?)",
                   (version, json.dumps([asdict(r) for r in rules], ensure_ascii=False), json.dumps(policy, ensure_ascii=False), now))
        contract = digest([cfg.values["source"][k] for k in ("namespace", "header_row", "sheets")] + [cfg.values["field_map"]])
        saved = db.execute("SELECT value FROM metadata WHERE key='import_contract'").fetchone()
        if saved and saved[0] != contract and db.execute("SELECT 1 FROM records LIMIT 1").fetchone():
            raise ValueError("字段映射/表头/门店标识在已有记录后发生改变。请备份并在新项目数据目录从原始归档重建，避免沿用错误解析结果；详见 README")
        db.execute("INSERT OR REPLACE INTO metadata(key,value) VALUES('import_contract',?)", (contract,))
        db.execute("UPDATE exceptions SET active=0,resolved_at=? WHERE exception_key LIKE 'file:%' OR exception_key='source:scan' OR exception_key='run:failure'", (now,))
        db.commit()
        source = adapter or FileAdapter(cfg.path("imports"), cfg.values["source"]["settle_seconds"])
        snapshots = source.snapshots()
        for snap in snapshots:
            file_key = "file:" + digest(str(snap.path))
            if snap.error:
                data_ok = False
                source_messages.append(snap.path.name + "：" + snap.error)
                issue(db, run_id, file_key, "数据读取或处理失败", snap.error, file_path=str(snap.path))
                db.commit()
                continue
            existing = db.execute("SELECT id,status FROM files WHERE sha256=?", (snap.sha256,)).fetchone()
            if existing and existing["status"] == "succeeded":
                skipped += 1
                continue
            try:
                kind, tables = read_tables(snap.blob, snap.path.suffix)
                mapped = map_rows(tables, cfg.values["source"], cfg.values["field_map"])
                archive = cfg.path("archive") / (snap.sha256[:20] + "_" + snap.path.name)
                atomic_bytes(archive, snap.blob)
                with db:
                    db.execute("""INSERT INTO files(sha256,name,source_path,archive_path,format,row_count,status,run_id,imported_at)
                        VALUES(?,?,?,?,?,?,'succeeded',?,?) ON CONFLICT(sha256) DO UPDATE SET status='succeeded',
                        archive_path=excluded.archive_path,format=excluded.format,row_count=excluded.row_count,
                        error=NULL,run_id=excluded.run_id,imported_at=excluded.imported_at""",
                               (snap.sha256, snap.path.name, str(snap.path), str(archive), kind, len(mapped), run_id, now))
                    fid = db.execute("SELECT id FROM files WHERE sha256=?", (snap.sha256,)).fetchone()[0]
                    n, u = import_rows(db, cfg, fid, snap.sha256, mapped, run_id, now)
                new += n
                updated += u
                imported += 1
                log.info("run=%s imported file_hash=%s rows=%s new=%s updated=%s", run_id, snap.sha256[:12], len(mapped), n, u)
            except Exception as exc:
                db.rollback()
                data_ok = False
                message = f"{type(exc).__name__}：{exc}"
                source_messages.append(snap.path.name + "：" + message)
                with db:
                    db.execute("""INSERT INTO files(sha256,name,source_path,status,error,run_id) VALUES(?,?,?,'failed',?,?)
                        ON CONFLICT(sha256) DO UPDATE SET status='failed',error=excluded.error,run_id=excluded.run_id""",
                               (snap.sha256, snap.path.name, str(snap.path), message, run_id))
                    issue(db, run_id, file_key, "数据读取或处理失败", message, file_path=str(snap.path))
                log.error("run=%s import_failed file_hash=%s error=%s", run_id, snap.sha256[:12], message)
        if not snapshots and not db.execute("SELECT 1 FROM files WHERE status='succeeded' LIMIT 1").fetchone():
            data_ok = False
            source_messages.append("尚未导入消费明细；客户列表不能替代施工流水")
            issue(db, run_id, "source:scan", "缺少消费明细", source_messages[-1])
        with db:
            valid, changed = recalculate(db, cfg, rules, version, run_id, today, now)
    except Exception as exc:
        db.rollback()
        data_ok = False
        failure = f"{type(exc).__name__}：{exc}"
        source_messages.append(failure)
        with db:
            issue(db, run_id, "run:failure", "任务处理失败", failure)
        log.exception("run=%s processing_failed", run_id)
    try:
        cycles = list(db.execute("SELECT * FROM cycles WHERE active=1"))
        days = [(date.fromisoformat(c["due_date"]) - today).days for c in cycles]
        last_import = db.execute("SELECT MAX(imported_at) FROM files WHERE status='succeeded'").fetchone()[0]
        errors = db.execute("SELECT COUNT(*) FROM exceptions WHERE active=1").fetchone()[0]
        readiness = cfg.values["business"]["confirmed"] and 'rules' in locals() and any(r.enabled for r in rules)
        scan_status = "本次数据未成功更新；名单仅供核对，暂停普通回访提醒" if not data_ok else (
            "本地文件扫描成功；本次无新增文件，不代表 SCRM 已同步" if imported == 0 else "本地消费文件已更新；SCRM 直连尚未接通")
        summary = {
            "报表日期（门店本地）": today, "生成时间（门店本地）": now_dt.replace(tzinfo=None),
            "数据标识": "仅合成测试数据" if demo else "生产数据（未使用测试数据）",
            "任务编号": run_id, "数据读取是否成功": "是" if data_ok else "否",
            "数据更新状态": scan_status, "本次新增消费记录数": new, "本次更新消费记录数": updated,
            "本次成功导入文件数": imported, "本次跳过重复文件数": skipped,
            "成功识别的周期项目数（有效记录总数）": valid,
            "新增或更新的施工周期数": changed, "今日到期车辆数": len({c["vehicle_key"] for c, d in zip(cycles, days) if d == 0}),
            "未来7天到期车辆数": len({c["vehicle_key"] for c, d in zip(cycles, days) if 1 <= d <= 7}),
            "未来30天到期车辆数": len({c["vehicle_key"] for c, d in zip(cycles, days) if 1 <= d <= 30}),
            "逾期车辆数": len({c["vehicle_key"] for c, d in zip(cycles, days) if d < 0}), "异常记录数": errors,
            "最近消费文件导入时间": last_import or "尚无", "SCRM数据覆盖截止时间": "未获官方同步信息，无法确认",
            "门店业务规则已确认": "是" if cfg.values["business"]["confirmed"] else "否",
            "更新错误": "；".join(source_messages) or "无",
            "名单口径": "今日新增按首次识别日期；未来7/30天均从明天起且相互包含；同一车辆多个项目按车辆去重统计",
            "提醒口径": "只提醒未联系且进入配置提前天数的项目；已联系/已预约仅保留报表；暂缓到期后恢复",
        }
        report = generate_report(db, cfg.path("reports"), run_id, today, summary, now_dt, demo)
        try:
            notice = dispatch(db, cfg, run_id, today, now, report, data_ok, scan_status, notifier)
        except Exception as exc:
            db.rollback()
            notice = {"status": "failed", "count": 0, "error": str(exc)}
            log.exception("run=%s notification_failed", run_id)
        summary["桌面通知状态"] = notice["status"]
        summary["本次待提醒项目数"] = notice["count"]
        report = generate_report(db, cfg.path("reports"), run_id, today, summary, now_dt, demo)
        status = "failed" if failure else "partial" if not data_ok else "needs_configuration" if not readiness else "succeeded"
        result = {"run_id": run_id, "status": status, "read_success": data_ok, "report": str(report),
                  "new_records": new, "updated_records": updated, "valid_records": valid, "exception_count": errors,
                  "notification": notice, "source_message": scan_status,
                  "exit_code": 1 if failure else 2 if not data_ok or not readiness or notice["status"] == "failed" else 0}
        with db:
            db.execute("UPDATE runs SET finished_at=?,status=?,read_success=?,summary_json=?,report_path=?,error=? WHERE id=?",
                       (local_now(cfg.timezone).isoformat(timespec="seconds"), status, int(data_ok), json.dumps(summary, ensure_ascii=False, default=str), str(report), failure, run_id))
        atomic_bytes(cfg.path("reports") / "latest.json", json.dumps(result, ensure_ascii=False, indent=2).encode("utf-8"))
        log.info("run=%s finished status=%s new=%s updated=%s valid=%s errors=%s notice=%s", run_id, status, new, updated, valid, errors, notice["status"])
        return result
    except Exception as exc:
        db.rollback()
        with db:
            db.execute("UPDATE runs SET finished_at=?,status='failed',error=? WHERE id=?", (now, str(exc), run_id))
        log.exception("run=%s report_or_finalization_failed", run_id)
        raise
    finally:
        db.close()
