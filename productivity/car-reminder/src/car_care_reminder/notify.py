from __future__ import annotations

import json
import os
import subprocess
import sys
from datetime import date, datetime
from pathlib import Path

from .storage import rows
from .util import atomic_bytes


class WindowsNotifier:
    def __init__(self, root: Path):
        self.root = root

    def send(self, title: str, message: str) -> tuple[str, str]:
        if os.name != "nt":
            return "failed", "当前不是 Windows，未提交桌面通知"
        script = self.root / "scripts/notify.ps1"
        if not script.exists() and getattr(sys, "frozen", False):
            script = Path(sys._MEIPASS) / "scripts/notify.ps1"
        payload = self.root / "data/notification_payload.json"
        atomic_bytes(payload, json.dumps({"title": title, "message": message}, ensure_ascii=False).encode("utf-8"))
        try:
            result = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
                                     "-File", str(script), "-PayloadPath", str(payload)],
                                    capture_output=True, timeout=25, creationflags=0x08000000)
            if result.returncode != 0:
                return "failed", result.stderr.decode("utf-8", errors="replace")[-1200:]
            return "submitted", "已向 Windows 提交通知；系统免打扰设置可能影响显示"
        except (OSError, subprocess.TimeoutExpired) as exc:
            return "failed", str(exc)


def category(cycle, today, override=None):
    if cycle["contact_status"] in ("已联系", "已预约"):
        return None
    if cycle["contact_status"] == "暂缓" and cycle["snooze_until"] and cycle["snooze_until"] > today.isoformat():
        return None
    days = (date.fromisoformat(cycle["due_date"]) - today).days
    lead = cycle["lead_days"] if override is None else override
    if days > lead:
        return None
    if days < 0:
        return "已逾期"
    if days == 0:
        return "今日到期"
    if days <= 7:
        return "未来7天"
    if days <= 30:
        return "未来30天"
    return "按规则提前提醒"


def dispatch(db, cfg, run_id, today, now, report, data_ok, source_message, notifier=None):
    settings = cfg.values["notifications"]
    if not settings["enabled"]:
        db.execute("INSERT INTO notification_attempts(run_id,created_at,kind,status,detail) VALUES(?,?,?,?,?)",
                   (run_id, now, "daily", "disabled", "配置已关闭桌面通知，未记录为发送成功"))
        db.commit()
        return {"status": "disabled", "count": 0}
    notifier = notifier or WindowsNotifier(cfg.root)
    if not data_ok:
        # Failure alerts may repeat after a failed OS submission; successful alerts once per day.
        previous = db.execute("SELECT 1 FROM notification_attempts WHERE substr(created_at,1,10)=? AND kind='data_failure' AND status IN ('submitted','uncertain','prepared')",
                              (today.isoformat(),)).fetchone()
        if previous:
            return {"status": "already_submitted", "count": 0}
        cur = db.execute("INSERT INTO notification_attempts(run_id,created_at,kind,status,detail) VALUES(?,?,?,?,?)",
                         (run_id, now, "data_failure", "prepared", source_message))
        db.commit()
        status, detail = notifier.send("周期施工提醒：本次数据未成功更新", f"{source_message}\n请查看报表和异常记录：{report.name}")
        db.execute("UPDATE notification_attempts SET status=?,detail=? WHERE id=?", (status, detail, cur.lastrowid))
        db.commit()
        return {"status": status, "count": 0}
    pending = []
    for c in rows(db, "SELECT * FROM cycles WHERE active=1"):
        kind = category(c, today, settings["lead_days_override"])
        if not kind:
            continue
        old = db.execute("SELECT * FROM reminders WHERE vehicle_key=? AND project=? AND reminder_date=? AND category=?",
                         (c["vehicle_key"], c["project"], today.isoformat(), kind)).fetchone()
        if old and old["status"] != "failed":
            continue
        db.execute("""INSERT INTO reminders(vehicle_key,project,cycle_key,reminder_date,category,status,attempted_at,run_id)
            VALUES(?,?,?,?,?,'prepared',?,?) ON CONFLICT(vehicle_key,project,reminder_date,category)
            DO UPDATE SET status='prepared',attempted_at=excluded.attempted_at,run_id=excluded.run_id,cycle_key=excluded.cycle_key""",
                   (c["vehicle_key"], c["project"], c["cycle_key"], today.isoformat(), kind, now, run_id))
        pending.append((c["vehicle_key"], c["project"], kind))
    if not pending:
        db.commit()
        return {"status": "no_pending", "count": 0}
    cur = db.execute("INSERT INTO notification_attempts(run_id,created_at,kind,status,reminder_count) VALUES(?,?,?,'prepared',?)",
                     (run_id, now, "daily", len(pending)))
    attempt_id = cur.lastrowid
    # Commit reservation before OS interaction. After a crash, mark uncertain and never silently resend.
    db.commit()
    counts = {k: sum(1 for p in pending if p[2] == k) for k in sorted({p[2] for p in pending})}
    message = "，".join(f"{k} {v} 项" for k, v in counts.items()) + f"。查看：{report.name}"
    status, detail = notifier.send("周期施工待回访", message)
    for vehicle, project, kind in pending:
        db.execute("UPDATE reminders SET status=?,sent_at=?,error=? WHERE vehicle_key=? AND project=? AND reminder_date=? AND category=?",
                   (status, now if status == "submitted" else None, detail, vehicle, project, today.isoformat(), kind))
    db.execute("UPDATE notification_attempts SET status=?,detail=? WHERE id=?", (status, detail, attempt_id))
    db.commit()
    return {"status": status, "count": len(pending)}
