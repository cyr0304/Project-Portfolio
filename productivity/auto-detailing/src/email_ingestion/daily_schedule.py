"""Preserve the daily cadence across logins and process restarts."""
import sqlite3
from datetime import datetime, timedelta
from pathlib import Path
from ..common import CHINA
from ..errors import IntakeError


def seconds_until_due(root, interval, at=None, daily_time=None):
    current=(at or datetime.now(CHINA)).astimezone(CHINA)
    slot=None
    if daily_time is not None:
        try:
            hour,minute=map(int,daily_time.split(':'))
            slot=current.replace(hour=hour,minute=minute,second=0,microsecond=0)
        except (ValueError,TypeError,AttributeError):
            raise IntakeError('DAILY_CHECK_TIME_INVALID') from None
        # Even a first-ever/early login waits for the report's dispatch window.
        if current < slot:
            return (slot-current).total_seconds()
    path=Path(root)/'data/database/ingestion.sqlite3'
    if not path.is_file():
        return 0
    db=None
    try:
        db=sqlite3.connect(path.as_uri()+'?mode=ro',uri=True,timeout=15)
        row=db.execute("SELECT MAX(started_at) FROM runs WHERE operation IN ('receive','poll') AND result_code='CYCLE_COMPLETE'").fetchone()
        if not row or not row[0]:
            return 0
        previous=datetime.fromisoformat(row[0])
        if previous.tzinfo is None:
            raise ValueError()
        if slot is not None:
            previous=previous.astimezone(CHINA)
            if previous.date()==current.date() and previous>=slot:
                return (slot+timedelta(days=1)-current).total_seconds()
            # A missed slot is caught up now. A check before today's slot does
            # not count as today's scheduled reception.
            return 0
        elapsed=(current-previous).total_seconds()
        return min(interval,max(0,interval-elapsed))
    except (sqlite3.Error,ValueError):
        raise IntakeError('DAILY_SCHEDULE_STATE_READ_FAILED') from None
    finally:
        if db is not None:
            db.close()
