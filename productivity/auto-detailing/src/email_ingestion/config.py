import json
import re
from datetime import date
from email.utils import parseaddr
from pathlib import Path
from ..common import local_path
from ..errors import IntakeError

EXPECTED_SHEETS = ['今天该回访', '近7天已逾期', '金卡30天内到期', '金卡已过期90天内', '近3天将到期']


def load_config(path):
    try:
        c = json.loads(Path(path).read_text(encoding='utf-8-sig'))
    except (OSError, ValueError):
        raise IntakeError('CONFIG_MISSING_OR_INVALID_JSON') from None
    check_config(c)
    return c


def check_config(c):
    try:
        if c['host'] != 'imap.qq.com' or c['port'] != 993 or c['encryption'] != 'SSL/TLS':
            raise ValueError()
        if not c['senders'] or not c['subject_keywords'] or not c['filename_regex']:
            raise ValueError()
        for sender in c['senders']:
            if parseaddr(sender)[1] != sender or '@' not in sender or not sender.isascii():
                raise ValueError()
        if any(not isinstance(s, str) or not s.strip() for s in c['subject_keywords']):
            raise ValueError()
        if any(ch in c['folder'] for ch in '\r\n\x00') or not c['folder']:
            raise ValueError()
        date.fromisoformat(c['since_date'])
        if not 60 <= c['poll_interval_seconds'] <= 86400:
            raise ValueError()
        if 'daily_check_time' in c and not re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d',c['daily_check_time']):
            raise IntakeError('DAILY_CHECK_TIME_INVALID')
        if c.get('schedule_timezone','Asia/Shanghai')!='Asia/Shanghai':
            raise IntakeError('SCHEDULE_TIMEZONE_UNSUPPORTED')
        for key in ['max_candidates_per_poll', 'max_attachment_bytes', 'max_message_bytes', 'timeout_seconds']:
            if not isinstance(c[key], int) or c[key] < 1:
                raise ValueError()
        if c['allowed_extensions'] != ['.xlsx']:
            raise IntakeError('ONLY_XLSX_SUPPORTED_IN_PHASE1')
        if 'report_date' not in re.compile(c['filename_regex']).groupindex:
            raise IntakeError('FILENAME_REGEX_NEEDS_REPORT_DATE_NAMED_GROUP')
        if c['credentials']['provider'] not in ['windows_dpapi', 'environment']:
            raise ValueError()
        # Credentials are never accepted in a normal JSON configuration.
        text_keys = set()
        def walk(obj):
            if isinstance(obj, dict):
                for k,v in obj.items():
                    text_keys.add(k.casefold()); walk(v)
            elif isinstance(obj, list):
                for v in obj: walk(v)
        walk(c)
        if text_keys & {'password', 'auth_code', 'authorization_code', 'secret', 'api_key'}:
            raise IntakeError('PLAINTEXT_CREDENTIAL_CONFIG_FORBIDDEN')
    except IntakeError:
        raise
    except (KeyError, TypeError, ValueError, re.error):
        raise IntakeError('CONFIG_FIELDS_INVALID') from None


def filename_allowed(name, c):
    if not name or name != name.strip() or any(x in name for x in '/\\:\r\n\x00'):
        return False
    if len(name) > 180 or Path(name).suffix.lower() not in c['allowed_extensions']:
        return False
    return re.fullmatch(c['filename_regex'], name, re.IGNORECASE) is not None
