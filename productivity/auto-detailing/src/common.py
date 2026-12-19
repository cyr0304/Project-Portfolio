import hashlib
import json
import os
from datetime import datetime, timezone, timedelta
from pathlib import Path
from .errors import IntakeError

ROOT = Path(__file__).resolve().parents[1]
CHINA = timezone(timedelta(hours=8))


def now():
    return datetime.now(CHINA).isoformat(timespec='seconds')


def digest(data):
    return hashlib.sha256(data).hexdigest()


def json_bytes(value):
    return json.dumps(value, ensure_ascii=False, indent=2, default=str).encode('utf-8')


def local_path(root, relative):
    root = Path(root).resolve()
    p = (root / relative).resolve()
    if p == root or not p.is_relative_to(root):
        raise IntakeError('LOCAL_PATH_OUTSIDE_PROJECT')
    return p


def write_once(path, data):
    """No overwrite; recover a previously completed identical write after a crash."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        if path.read_bytes() != data:
            raise IntakeError('LOCAL_FILE_CONFLICT')
        return
    temp = path.with_name(path.name + '.part')
    with open(temp, 'wb') as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())
    # A single writer is enforced by RunLock; never replace an existing original.
    if path.exists():
        temp.unlink(missing_ok=True)
        if path.read_bytes() != data:
            raise IntakeError('LOCAL_FILE_CONFLICT')
        return
    os.rename(temp, path)


class RunLock:
    """OS lock is automatically released on crash; the lock file may remain."""
    def __init__(self, root, filename='ingestion.lock'):
        if Path(filename).name != filename:
            raise IntakeError('LOCK_FILENAME_INVALID')
        p = Path(root) / 'data' / filename
        p.parent.mkdir(parents=True, exist_ok=True)
        self.file = open(p, 'a+b')

    def __enter__(self):
        try:
            if os.fstat(self.file.fileno()).st_size == 0:
                self.file.write(b'0')
                self.file.flush()
            self.file.seek(0)
            if os.name == 'nt':
                import msvcrt
                msvcrt.locking(self.file.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(self.file, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except (OSError, BlockingIOError):
            self.file.close()
            raise IntakeError('ANOTHER_INSTANCE_RUNNING') from None
        return self

    def __exit__(self, *_):
        if os.name == 'nt':
            import msvcrt
            self.file.seek(0)
            msvcrt.locking(self.file.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            fcntl.flock(self.file, fcntl.LOCK_UN)
        self.file.close()
