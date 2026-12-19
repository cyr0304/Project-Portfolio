from ..common import now

SCHEMA='''
CREATE TABLE IF NOT EXISTS schema_migrations(version TEXT PRIMARY KEY,applied_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS followup_tasks(
 task_id TEXT PRIMARY KEY REFERENCES task_candidates(task_key),short_id TEXT NOT NULL UNIQUE,
 review_status TEXT NOT NULL DEFAULT '待审核',selected_variant TEXT NOT NULL DEFAULT '默认',
 final_text TEXT NOT NULL DEFAULT '',send_status TEXT NOT NULL DEFAULT '未发送',sent_at TEXT,
 contact_result TEXT NOT NULL DEFAULT '',staff_note TEXT NOT NULL DEFAULT '',appointment_at TEXT,
 consumption_amount TEXT,reviewed_by TEXT NOT NULL DEFAULT '',row_version INTEGER NOT NULL DEFAULT 1,
 current_generation INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS message_drafts(
 task_id TEXT NOT NULL REFERENCES followup_tasks,generation INTEGER NOT NULL,variant TEXT NOT NULL,
 safe_text TEXT NOT NULL,local_text TEXT NOT NULL,provider TEXT NOT NULL,context_hash TEXT NOT NULL,
 knowledge_hash TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(task_id,generation,variant));
CREATE TABLE IF NOT EXISTS generation_attempts(
 attempt_id INTEGER PRIMARY KEY AUTOINCREMENT,task_id TEXT NOT NULL,provider TEXT NOT NULL,
 status TEXT NOT NULL,error_code TEXT,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS model_context_cache(
 context_hash TEXT NOT NULL,knowledge_hash TEXT NOT NULL,adapter_hash TEXT NOT NULL,
 variants_json TEXT NOT NULL,created_at TEXT NOT NULL,
 PRIMARY KEY(context_hash,knowledge_hash,adapter_hash));
CREATE TABLE IF NOT EXISTS review_records(
 review_id INTEGER PRIMARY KEY AUTOINCREMENT,task_id TEXT NOT NULL REFERENCES followup_tasks,
 previous_status TEXT NOT NULL,new_status TEXT NOT NULL,final_text TEXT NOT NULL,operator TEXT NOT NULL,
 workbook_id TEXT NOT NULL,at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS contact_records(
 contact_id INTEGER PRIMARY KEY AUTOINCREMENT,task_id TEXT NOT NULL REFERENCES followup_tasks,
 send_status TEXT NOT NULL,sent_at TEXT,result TEXT,staff_note TEXT,appointment_at TEXT,
 consumption_amount TEXT,operator TEXT NOT NULL,workbook_id TEXT NOT NULL,at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS workbooks(
 workbook_id TEXT PRIMARY KEY,report_date TEXT NOT NULL,source_sha256 TEXT,
 relative_path TEXT NOT NULL,file_hash TEXT NOT NULL,state_fingerprint TEXT NOT NULL,exported_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS workbook_rows(
 workbook_id TEXT NOT NULL REFERENCES workbooks,task_id TEXT NOT NULL REFERENCES followup_tasks,
 exported_version INTEGER NOT NULL,last_applied_version INTEGER NOT NULL,immutable_hash TEXT NOT NULL,
 snapshot_json TEXT NOT NULL,PRIMARY KEY(workbook_id,task_id));
CREATE TABLE IF NOT EXISTS review_imports(
 file_hash TEXT PRIMARY KEY,workbook_id TEXT NOT NULL,changed_rows INTEGER NOT NULL,at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS review_import_failures(
 failure_id INTEGER PRIMARY KEY AUTOINCREMENT,file_hash TEXT NOT NULL,codes TEXT NOT NULL,at TEXT NOT NULL);
'''


def migrate(db):
    db.executescript(SCHEMA)
    with db:
        for table,field,type_sql in [('review_records','variant','TEXT'),('review_records','draft_generation','INTEGER'),('contact_records','reviewed_message','TEXT')]:
            columns={r[1] for r in db.execute('PRAGMA table_info('+table+')')}
            if field not in columns:db.execute('ALTER TABLE '+table+' ADD COLUMN '+field+' '+type_sql)
        db.execute('INSERT OR IGNORE INTO schema_migrations VALUES(?,?)',('phase2_v2',now()))
