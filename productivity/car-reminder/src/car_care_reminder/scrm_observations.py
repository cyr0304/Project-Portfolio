"""Index observed card-consumption DOM pages; never infer service or collection completion."""
from __future__ import annotations

import hashlib
import json
from datetime import datetime
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from .storage import connect
from .util import atomic_bytes, local_now, project_lock

FIELDS = (
    ("orderNo", "订单编号"), ("create_timeCn", "订单时间"),
    ("store_name", "所属门店"), ("car_no", "车牌号"),
    ("name", "客户姓名"), ("item_name", "项目/商品"),
    ("typeCn", "支付方式"), ("amountCn", "支付内容"),
)

SCHEMA = """
CREATE TABLE IF NOT EXISTS scrm_dom_pages (
 sha256 TEXT PRIMARY KEY, source_url TEXT NOT NULL, observed_at TEXT NOT NULL,
 member_card_id TEXT NOT NULL, page_number INTEGER NOT NULL,
 total_pages INTEGER NOT NULL, total_records INTEGER NOT NULL,
 row_count INTEGER NOT NULL, archive_path TEXT NOT NULL, staged_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS scrm_dom_rows (
 page_sha256 TEXT NOT NULL REFERENCES scrm_dom_pages(sha256),
 row_number INTEGER NOT NULL, raw_json TEXT NOT NULL,
 reconciliation_status TEXT NOT NULL DEFAULT 'unreconciled',
 PRIMARY KEY(page_sha256,row_number)
);
"""


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("原始观察包含重复JSON字段")
        result[key] = value
    return result


def parse_card_observation(blob: bytes):
    """Validate the observed schema, not the truth of a supplied file's provenance."""
    doc = json.loads(blob.decode("utf-8-sig"), object_pairs_hook=_unique_object)
    if not isinstance(doc, dict) or doc.get("capture_type") != "visible_dom":
        raise ValueError("仅支持已观察的 visible_dom 卡消费原文格式")
    url = urlsplit(doc.get("source_url", ""))
    if (url.scheme != "https" or url.netloc != "scrm2.9daye.com.cn"
            or url.path != "/erpmembercard/doCardDetail.html" or url.fragment):
        raise ValueError("来源必须为已核实的门店系统卡消费页面")
    query = parse_qs(url.query, keep_blank_values=True)
    if set(query) - {"memberCardId", "memberId", "name", "cardName"}:
        raise ValueError("来源参数发生变化，需重新核实")
    for key in ("memberCardId", "memberId"):
        if len(query.get(key, [])) != 1 or not query[key][0].isascii() or not query[key][0].isdigit():
            raise ValueError("来源缺少唯一会员卡或会员编号")
    observed = datetime.fromisoformat(doc.get("observed_at", "").replace("Z", "+00:00"))
    if observed.tzinfo is None:
        raise ValueError("观察时间必须带时区；不能冒充源记录更新时间")
    if not isinstance(doc.get("raw_text"), str) or not doc["raw_text"].strip():
        raise ValueError("缺少页面原文")
    tables = doc.get("tables", [])
    if not isinstance(tables, list) or any(not isinstance(t, dict) for t in tables):
        raise ValueError("页面表格结构无效")
    headers = [t for t in tables if t.get("className") == "datagrid-htable"
               and any(c.get("field") == "orderNo" for r in t.get("rows", []) for c in r)]
    expected = [{"field": key, "text": label} for key, label in FIELDS]
    if len(headers) != 1 or headers[0].get("rows") != [expected]:
        raise ValueError("消费表头发生变化，需重新核实，不猜测字段映射")
    data = []
    expected_fields = [key for key, _ in FIELDS]
    for table in tables:
        if table.get("className") != "datagrid-btable":
            continue
        for row in table.get("rows", []):
            # EasyUI also has a one-cell row-number table; it is not a consumption row.
            if not any(c.get("field") in expected_fields for c in row):
                continue
            if [c.get("field") for c in row] != expected_fields or any(not isinstance(c.get("text"), str) for c in row):
                raise ValueError("消费行字段缺失、重复或顺序改变")
            values = {c["field"]: c["text"] for c in row}
            if not values["orderNo"].strip() or not values["car_no"].strip() or not values["item_name"].strip():
                raise ValueError("消费行缺少订单号、实际车牌或项目原文")
            # Keep punctuation, repeated order rows, other vehicles and payment text verbatim.
            data.append(values)
    paging = doc.get("paging", {})
    for key in ("page", "total_pages", "total_records"):
        if type(paging.get(key)) is not int:
            raise ValueError("缺少可靠分页观察")
    if not (1 <= paging["page"] <= paging["total_pages"] <= paging["total_records"]):
        raise ValueError("分页总数不一致；尚未核实零记录页面格式")
    if not data or len(data) > paging["total_records"]:
        raise ValueError("非空总数与实际行不符，不能把读取失败当作零消费")
    if paging["total_pages"] == 1 and len(data) != paging["total_records"]:
        raise ValueError("单页记录未读取完整")
    return doc, query["memberCardId"][0], data


def stage_card_observation(cfg, path: Path):
    blob = path.read_bytes()
    doc, card_id, data = parse_card_observation(blob)
    sha = hashlib.sha256(blob).hexdigest()
    archive = cfg.path("archive") / "scrm_dom" / f"{sha}.json"
    with project_lock(cfg.path("database").parent / "task.lock"):
        db = connect(cfg.path("database"))
        try:
            db.executescript(SCHEMA)
            if archive.exists():
                if hashlib.sha256(archive.read_bytes()).hexdigest() != sha:
                    raise ValueError("已有原文归档校验失败，已停止；请先恢复归档")
            else:
                atomic_bytes(archive, blob)
            with db:
                paging = doc["paging"]
                added = db.execute("""INSERT OR IGNORE INTO scrm_dom_pages VALUES(?,?,?,?,?,?,?,?,?,?)""",
                                   (sha, doc["source_url"], doc["observed_at"], card_id,
                                    paging["page"], paging["total_pages"], paging["total_records"],
                                    len(data), str(archive.resolve()), local_now(cfg.timezone).isoformat())).rowcount
                if added:
                    db.executemany("INSERT INTO scrm_dom_rows(page_sha256,row_number,raw_json) VALUES(?,?,?)",
                                   [(sha, i, json.dumps(row, ensure_ascii=False)) for i, row in enumerate(data, 1)])
        finally:
            db.close()
    return {"status": "staged_unreconciled", "new_pages": added, "row_observations": len(data),
            "sha256": sha, "archive": str(archive.resolve()), "collection_complete": False,
            "message": "仅暂存原文观察；未确认施工/退款口径，未生成施工或提醒，未改变逐车牌任务状态。"}


def observation_status(cfg):
    path = cfg.path("database").resolve()
    if not path.exists():
        return {"pages": 0, "row_observations": 0, "collection_complete": False}
    import sqlite3
    db = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)
    try:
        exists = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='scrm_dom_pages'").fetchone()
        pages = db.execute("SELECT COUNT(*) FROM scrm_dom_pages").fetchone()[0] if exists else 0
        count = db.execute("SELECT COUNT(*) FROM scrm_dom_rows").fetchone()[0] if exists else 0
        return {"pages": pages, "row_observations": count, "collection_complete": False,
                "message": "条数为原文行观察次数，含不同观察版本，不能当作去重消费数或逐车采集覆盖数。"}
    finally:
        db.close()
