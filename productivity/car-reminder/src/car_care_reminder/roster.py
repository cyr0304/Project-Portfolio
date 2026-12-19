"""Customer profiles only supply query targets, never transaction history."""
from __future__ import annotations

import csv
import hashlib
import io
from pathlib import Path

from .storage import connect
from .tabular import read_tables
from .util import atomic_bytes, digest, local_now, normalized, project_lock, text

ROSTER_SCHEMA = """
CREATE TABLE IF NOT EXISTS roster_imports (
 sha256 TEXT PRIMARY KEY, source_path TEXT NOT NULL, created_at TEXT NOT NULL,
 source_rows INTEGER, usable_plates INTEGER, blank_plates INTEGER
);
CREATE TABLE IF NOT EXISTS roster_entries (
 entry_key TEXT PRIMARY KEY, roster_hash TEXT NOT NULL, source_row INTEGER,
 customer_id TEXT, plate TEXT, vehicle_id TEXT
);
CREATE TABLE IF NOT EXISTS collection_batches (
 batch_key TEXT PRIMARY KEY, roster_hash TEXT NOT NULL, local_date TEXT NOT NULL,
 route TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'planned', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS collection_tasks (
 task_key TEXT PRIMARY KEY, batch_key TEXT REFERENCES collection_batches(batch_key),
 plate TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued',
 last_attempt_at TEXT, completed_at TEXT, result_file TEXT, error TEXT,
 UNIQUE(batch_key,plate)
);
"""


def prepare_collection(cfg, profile_path: Path):
    blob = profile_path.read_bytes()
    sha = hashlib.sha256(blob).hexdigest()
    kind, tables = read_tables(blob, profile_path.suffix)
    if len(tables) != 1:
        raise ValueError("客户档案需为单一工作表，请先导出该表")
    table = tables[0]
    header = [text(c) for c in table.rows[0]]
    def column(options, required=True):
        matches = [i for i, name in enumerate(header) if name in options]
        if len(matches) != 1 and required:
            raise ValueError(f"档案缺少唯一字段：{' / '.join(options)}")
        return matches[0] if len(matches) == 1 else None
    ci, pi, vi = column(["客戶编号", "客户编号", "客户标识"]), column(["车牌号", "车牌"]), column(["车架号", "车辆唯一编号"], False)
    entries, blank = [], 0
    for number, row in enumerate(table.rows[1:], 2):
        if not any(text(x) for x in row):
            continue
        def value(i):
            return text(row[i]) if i is not None and i < len(row) else ""
        plate = normalized(value(pi)).upper()
        blank += int(not plate)
        entries.append((digest([sha, table.name, number]), sha, number, value(ci), plate, value(vi)))
    plates = sorted({e[4] for e in entries if e[4]})
    now = local_now(cfg.timezone)
    batch_key = digest([sha, now.date().isoformat()])
    with project_lock(cfg.path("database").parent / "task.lock"):
        db = connect(cfg.path("database"))
        try:
            db.executescript(ROSTER_SCHEMA)
            with db:
                db.execute("INSERT OR IGNORE INTO roster_imports VALUES(?,?,?,?,?,?)", (sha, str(profile_path), now.isoformat(), len(entries), len(plates), blank))
                db.executemany("INSERT OR IGNORE INTO roster_entries VALUES(?,?,?,?,?,?)", entries)
                db.execute("INSERT OR IGNORE INTO collection_batches(batch_key,roster_hash,local_date,route,created_at) VALUES(?,?,?,?,?)",
                           (batch_key, sha, now.date().isoformat(), "会员卡列表 → 卡消费记录 → 输入车牌号", now.isoformat()))
                db.executemany("INSERT OR IGNORE INTO collection_tasks(task_key,batch_key,plate) VALUES(?,?,?)",
                               [(digest([batch_key, plate]), batch_key, plate) for plate in plates])
        finally:
            db.close()
    out = io.StringIO(newline="")
    writer = csv.writer(out)
    writer.writerow(["批次编号", "车牌号", "采集状态", "来源路径"])
    for plate in plates:
        # CSV is intended for local operator review, protect spreadsheet formula interpretation.
        safe_plate = "'" + plate if plate.startswith(("=", "+", "-", "@")) else plate
        writer.writerow([batch_key, safe_plate, "待采集（未查询）", "会员卡列表/卡消费记录/按车牌查询"])
    path = cfg.path("database").parent / f"待采集车牌_{now.date().isoformat()}.csv"
    atomic_bytes(path, out.getvalue().encode("utf-8-sig"))
    return {"status": "planned_only", "profile_rows": len(entries), "unique_nonempty_plates": len(plates),
            "blank_plate_rows": blank, "batch_key": batch_key, "queue_file": str(path),
            "message": "仅准备逐车牌查询任务，尚未访问卡消费记录；未生成任何消费或施工记录。档案中的姓名、手机等字段未导入。"}
