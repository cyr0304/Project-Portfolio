from __future__ import annotations

import calendar
import hashlib
import json
import os
import re
import unicodedata
from contextlib import contextmanager
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo


def digest(value) -> str:
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True,
                                     default=str, separators=(",", ":")).encode()).hexdigest()


def text(value) -> str:
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return unicodedata.normalize("NFKC", str(value)).strip()


def normalized(value) -> str:
    return re.sub(r"\s+", "", text(value)).casefold()


def local_now(timezone: str) -> datetime:
    return datetime.now(ZoneInfo(timezone))


def parse_date(value, timezone: str) -> date:
    if isinstance(value, datetime):
        return value.astimezone(ZoneInfo(timezone)).date() if value.tzinfo else value.date()
    if isinstance(value, date):
        return value
    s = text(value)
    # Numeric serial dates are converted only by the actual Excel reader.
    if not s or re.fullmatch(r"\d+(\.\d+)?", s):
        raise ValueError("日期为空或为未声明格式的数字")
    s = s.replace("年", "-").replace("月", "-").replace("日", "").replace("/", "-")
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError("日期必须为 YYYY-MM-DD 或 ISO 日期时间（不猜测月/日顺序）") from exc
    return dt.astimezone(ZoneInfo(timezone)).date() if dt.tzinfo else dt.date()


def parse_updated(value, timezone: str) -> str:
    if not text(value):
        return ""
    dt = value if isinstance(value, datetime) else datetime.fromisoformat(text(value).replace("Z", "+00:00"))
    if not dt.tzinfo:
        dt = dt.replace(tzinfo=ZoneInfo(timezone))
    return dt.astimezone(ZoneInfo("UTC")).isoformat()


def next_date(start: date, mode: str, interval: int) -> date:
    if mode == "固定天数":
        return start + timedelta(days=interval)
    if mode != "自然月":
        raise ValueError(f"未知周期方式：{mode}")
    n = start.year * 12 + start.month - 1 + interval
    year, month = divmod(n, 12)
    return date(year, month + 1, min(start.day, calendar.monthrange(year, month + 1)[1]))


def atomic_bytes(path: Path, payload: bytes):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    try:
        with tmp.open("wb") as f:
            f.write(payload)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


@contextmanager
def project_lock(path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a+b") as f:
        if f.tell() == 0:
            f.write(b"0")
            f.flush()
        f.seek(0)
        try:
            if os.name == "nt":
                import msvcrt
                msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(f.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise RuntimeError("已有任务正在运行，请等待完成后再试") from exc
        try:
            yield
        finally:
            f.seek(0)
            if os.name == "nt":
                msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(f.fileno(), fcntl.LOCK_UN)
