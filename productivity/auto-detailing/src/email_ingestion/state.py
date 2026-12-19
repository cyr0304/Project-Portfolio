import sqlite3
from pathlib import Path
from ..common import now

SCHEMA='''
CREATE TABLE IF NOT EXISTS messages (
 mail_key TEXT PRIMARY KEY, uid_validity TEXT NOT NULL, uid TEXT NOT NULL,
 message_id TEXT, received_at TEXT NOT NULL, status TEXT NOT NULL, error_code TEXT);
CREATE TABLE IF NOT EXISTS attachments (
 mail_key TEXT NOT NULL, section TEXT NOT NULL, filename TEXT NOT NULL, sha256 TEXT,
 received_at TEXT NOT NULL, status TEXT NOT NULL, error_code TEXT,
 PRIMARY KEY(mail_key, section));
CREATE TABLE IF NOT EXISTS files (
 sha256 TEXT PRIMARY KEY, original_filename TEXT NOT NULL, inbox_path TEXT NOT NULL,
 received_at TEXT NOT NULL, status TEXT NOT NULL, report_date TEXT, archive_path TEXT,
 error_code TEXT, processed_at TEXT);
CREATE TABLE IF NOT EXISTS customers (
 local_customer_id TEXT PRIMARY KEY, name TEXT, phone TEXT, identity_basis TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS customer_phone ON customers(phone);
CREATE INDEX IF NOT EXISTS customer_name ON customers(name);
CREATE TABLE IF NOT EXISTS vehicles (
 local_vehicle_id TEXT PRIMARY KEY, local_customer_id TEXT NOT NULL REFERENCES customers,
 plate TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS intake_rows (
 file_sha256 TEXT NOT NULL, sheet TEXT NOT NULL, row_number INTEGER NOT NULL,
 local_customer_id TEXT, local_vehicle_id TEXT, status TEXT NOT NULL,
 anomaly_codes TEXT NOT NULL, local_payload TEXT NOT NULL,
 PRIMARY KEY(file_sha256, sheet, row_number));
CREATE TABLE IF NOT EXISTS task_candidates (
 task_key TEXT PRIMARY KEY, local_customer_id TEXT NOT NULL, local_vehicle_id TEXT,
 project_id TEXT NOT NULL, event_kind TEXT NOT NULL, event_date TEXT NOT NULL,
 task_type TEXT NOT NULL, status TEXT NOT NULL DEFAULT '待人工核对',
 created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS candidate_sources (
 task_key TEXT NOT NULL REFERENCES task_candidates, file_sha256 TEXT NOT NULL,
 sheet TEXT NOT NULL, row_number INTEGER NOT NULL,
 PRIMARY KEY(task_key,file_sha256,sheet,row_number));
CREATE TABLE IF NOT EXISTS runs (
 run_id INTEGER PRIMARY KEY AUTOINCREMENT, started_at TEXT NOT NULL,
 operation TEXT NOT NULL, result_code TEXT NOT NULL, summary TEXT NOT NULL);
'''


class State:
    def __init__(self, path):
        Path(path).parent.mkdir(parents=True,exist_ok=True)
        self.db=sqlite3.connect(path,timeout=15)
        self.db.row_factory=sqlite3.Row
        self.db.execute('PRAGMA foreign_keys=ON')
        self.db.execute('PRAGMA journal_mode=WAL')
        self.db.executescript(SCHEMA)

    def run(self, operation, result_code, summary):
        import json
        with self.db:
            self.db.execute('INSERT INTO runs(started_at,operation,result_code,summary) VALUES(?,?,?,?)',
                            (now(),operation,result_code,json.dumps(summary,ensure_ascii=False)))

    def close(self): self.db.close()

    def backup(self,path):
        if Path(path).exists(): raise FileExistsError('BACKUP_ALREADY_EXISTS')
        dst=sqlite3.connect(path)
        try: self.db.backup(dst)
        finally: dst.close()
