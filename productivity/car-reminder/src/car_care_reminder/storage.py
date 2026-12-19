from __future__ import annotations

import json
import sqlite3
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO metadata VALUES ('schema_version','1');
CREATE TABLE IF NOT EXISTS runs (
 id INTEGER PRIMARY KEY, started_at TEXT NOT NULL, as_of TEXT NOT NULL,
 finished_at TEXT, status TEXT NOT NULL DEFAULT 'running', read_success INTEGER DEFAULT 0,
 summary_json TEXT, report_path TEXT, error TEXT
);
CREATE TABLE IF NOT EXISTS files (
 id INTEGER PRIMARY KEY, sha256 TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
 source_path TEXT NOT NULL, archive_path TEXT, format TEXT, row_count INTEGER DEFAULT 0,
 status TEXT NOT NULL, error TEXT, run_id INTEGER REFERENCES runs(id), imported_at TEXT
);
CREATE TABLE IF NOT EXISTS revisions (
 id INTEGER PRIMARY KEY, record_key TEXT NOT NULL, payload_hash TEXT NOT NULL,
 normalized_json TEXT NOT NULL, raw_json TEXT NOT NULL,
 file_id INTEGER REFERENCES files(id), sheet TEXT NOT NULL, row_number INTEGER NOT NULL,
 run_id INTEGER REFERENCES runs(id), observed_at TEXT NOT NULL,
 UNIQUE(record_key,payload_hash)
);
CREATE TABLE IF NOT EXISTS records (
 record_key TEXT PRIMARY KEY, current_revision INTEGER REFERENCES revisions(id),
 identity_quality TEXT NOT NULL, signature TEXT NOT NULL,
 conflict INTEGER NOT NULL DEFAULT 0, disposition TEXT NOT NULL DEFAULT 'review',
 issues_json TEXT NOT NULL DEFAULT '[]', updated_run INTEGER REFERENCES runs(id)
);
CREATE TABLE IF NOT EXISTS file_rows (
 file_id INTEGER REFERENCES files(id), sheet TEXT, row_number INTEGER,
 record_key TEXT REFERENCES records(record_key), revision_id INTEGER REFERENCES revisions(id),
 PRIMARY KEY(file_id,sheet,row_number)
);
CREATE TABLE IF NOT EXISTS rule_versions (
 version TEXT PRIMARY KEY, rules_json TEXT NOT NULL, policy_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS vehicle_aliases (
 alias TEXT PRIMARY KEY, vehicle_key TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS history (
 record_key TEXT PRIMARY KEY REFERENCES records(record_key), revision_id INTEGER,
 customer_id TEXT NOT NULL, vehicle_key TEXT NOT NULL, plate TEXT, vehicle_id TEXT,
 project TEXT NOT NULL, service_date TEXT NOT NULL, due_date TEXT NOT NULL,
 mode TEXT, interval INTEGER, lead_days INTEGER, rule_version TEXT NOT NULL,
 source TEXT, first_run INTEGER, updated_run INTEGER
);
CREATE TABLE IF NOT EXISTS cycles (
 cycle_key TEXT PRIMARY KEY, vehicle_key TEXT NOT NULL, project TEXT NOT NULL,
 base_record TEXT NOT NULL, revision_id INTEGER, customer_id TEXT NOT NULL,
 plate TEXT, vehicle_id TEXT, service_date TEXT NOT NULL, due_date TEXT NOT NULL,
 mode TEXT, interval INTEGER, lead_days INTEGER, rule_version TEXT,
 source TEXT, active INTEGER NOT NULL DEFAULT 1,
 contact_status TEXT NOT NULL DEFAULT '未联系', snooze_until TEXT,
 UNIQUE(vehicle_key,project,base_record,revision_id,due_date,rule_version)
);
CREATE UNIQUE INDEX IF NOT EXISTS active_cycle ON cycles(vehicle_key,project) WHERE active=1;
CREATE TABLE IF NOT EXISTS contacts (
 id INTEGER PRIMARY KEY, cycle_key TEXT NOT NULL REFERENCES cycles(cycle_key),
 status TEXT NOT NULL, appointment_date TEXT, snooze_until TEXT,
 note TEXT NOT NULL, operator TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS decisions (
 id INTEGER PRIMARY KEY, record_key TEXT NOT NULL REFERENCES records(record_key),
 revision_id INTEGER NOT NULL, action TEXT NOT NULL,
 note TEXT NOT NULL, operator TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS exceptions (
 exception_key TEXT PRIMARY KEY, kind TEXT NOT NULL, detail TEXT NOT NULL,
 record_key TEXT, file_path TEXT, active INTEGER NOT NULL DEFAULT 1,
 first_run INTEGER, last_run INTEGER, resolved_at TEXT
);
CREATE TABLE IF NOT EXISTS reminders (
 id INTEGER PRIMARY KEY, vehicle_key TEXT NOT NULL, project TEXT NOT NULL,
 cycle_key TEXT NOT NULL, reminder_date TEXT NOT NULL, category TEXT NOT NULL,
 status TEXT NOT NULL, attempted_at TEXT, sent_at TEXT, error TEXT, run_id INTEGER,
 UNIQUE(vehicle_key,project,reminder_date,category)
);
CREATE TABLE IF NOT EXISTS notification_attempts (
 id INTEGER PRIMARY KEY, run_id INTEGER, created_at TEXT, kind TEXT NOT NULL,
 status TEXT NOT NULL, detail TEXT, reminder_count INTEGER NOT NULL DEFAULT 0
);
"""


def connect(path: Path) -> sqlite3.Connection:
    db = sqlite3.connect(path, timeout=30)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("PRAGMA journal_mode=WAL")
    db.execute("PRAGMA synchronous=FULL")
    db.executescript(SCHEMA)
    if db.execute("SELECT value FROM metadata WHERE key='schema_version'").fetchone()[0] != "1":
        db.close()
        raise ValueError("数据库版本不兼容，请先备份数据库并使用匹配的程序")
    db.commit()
    return db


def rows(db, sql: str, params=()) -> list[dict]:
    return [dict(r) for r in db.execute(sql, params)]


def issue(db, run_id: int, key: str, kind: str, detail: str, record_key=None, file_path=None):
    db.execute("""INSERT INTO exceptions(exception_key,kind,detail,record_key,file_path,first_run,last_run)
        VALUES(?,?,?,?,?,?,?) ON CONFLICT(exception_key) DO UPDATE SET
        kind=excluded.kind,detail=excluded.detail,active=1,last_run=excluded.last_run,resolved_at=NULL""",
               (key, kind, detail, record_key, file_path, run_id, run_id))


def latest_decision(db, key, revision_id):
    return db.execute("SELECT * FROM decisions WHERE record_key=? AND revision_id=? ORDER BY id DESC LIMIT 1",
                      (key, revision_id)).fetchone()


def decide(db, key: str, action: str, note: str, operator: str, now: str, expected_revision=None):
    if action not in ("include", "exclude", "reset") or not note.strip() or not operator.strip():
        raise ValueError("审核操作必须为 include/exclude/reset，且需要处理说明和操作人")
    record = db.execute("SELECT current_revision FROM records WHERE record_key=?", (key,)).fetchone()
    if not record:
        raise ValueError("记录不存在")
    if expected_revision is not None and record[0] != expected_revision:
        raise ValueError("记录版本已变化，请关闭审核窗口并刷新后重新核对")
    db.execute("INSERT INTO decisions(record_key,revision_id,action,note,operator,created_at) VALUES(?,?,?,?,?,?)",
               (key, record[0], action, note.strip(), operator.strip(), now))


def set_contact(db, cycle_key: str, status: str, note: str, operator: str, now: str,
                appointment_date=None, snooze_until=None):
    if status not in ("未联系", "已联系", "已预约", "暂缓") or not note.strip() or not operator.strip():
        raise ValueError("请填写有效联系状态、说明和操作人")
    from datetime import date
    today = date.fromisoformat(now[:10])
    if status == "暂缓" and (not snooze_until or date.fromisoformat(snooze_until) <= today):
        raise ValueError("暂缓日期必须晚于今天")
    if status == "已预约" and (not appointment_date or date.fromisoformat(appointment_date) < today):
        raise ValueError("已预约必须填写今天或以后的预约日期")
    if not db.execute("SELECT 1 FROM cycles WHERE cycle_key=? AND active=1", (cycle_key,)).fetchone():
        raise ValueError("该周期已失效，请刷新名单")
    db.execute("INSERT INTO contacts(cycle_key,status,appointment_date,snooze_until,note,operator,created_at) VALUES(?,?,?,?,?,?,?)",
               (cycle_key, status, appointment_date, snooze_until, note.strip(), operator.strip(), now))
    db.execute("UPDATE cycles SET contact_status=?,snooze_until=? WHERE cycle_key=?",
               (status, snooze_until if status == "暂缓" else None, cycle_key))
