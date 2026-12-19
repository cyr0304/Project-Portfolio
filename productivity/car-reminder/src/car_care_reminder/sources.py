"""Adapters return immutable byte snapshots. Future APIs must implement this boundary."""
from __future__ import annotations

import hashlib
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol


@dataclass
class Snapshot:
    path: Path
    blob: bytes
    sha256: str
    error: str = ""


class SourceAdapter(Protocol):
    def snapshots(self) -> list[Snapshot]: ...


class FileAdapter:
    def __init__(self, folder: Path, settle_seconds: float):
        self.folder, self.settle_seconds = folder, settle_seconds

    def snapshots(self) -> list[Snapshot]:
        if not self.folder.is_dir():
            raise ValueError(f"数据来源文件夹不存在：{self.folder}")
        found = []
        for p in sorted(self.folder.iterdir(), key=lambda x: x.name.casefold()):
            if not p.is_file() or p.name.startswith("~$") or p.suffix.lower() not in (".xls", ".xlsx", ".csv", ".tsv"):
                continue
            try:
                before = p.stat()
                blob = p.read_bytes()
                after = p.stat()
                sha = hashlib.sha256(blob).hexdigest()
                if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
                    raise ValueError("文件读取期间发生变化；等待导出完成后重试")
                if time.time() - after.st_mtime < self.settle_seconds:
                    raise ValueError("文件可能仍在写入；等待几秒后重试")
                found.append(Snapshot(p, blob, sha))
            except (OSError, ValueError) as exc:
                found.append(Snapshot(p, b"", "", str(exc)))
        return found
