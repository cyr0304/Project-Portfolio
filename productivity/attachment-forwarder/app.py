"""Windows QQ attachment forwarder. Standard library only; no embedded credentials."""
from __future__ import annotations

import argparse
import base64
import copy
import ctypes
import hashlib
import imaplib
import json
import logging
from logging.handlers import RotatingFileHandler
import os
from pathlib import Path
import queue
import re
import smtplib
import socket
import sqlite3
import ssl
import subprocess
import sys
import threading
import time
from contextlib import closing, suppress
from datetime import datetime
from email import policy
from email.message import EmailMessage
from email.parser import BytesParser
from email.utils import formatdate, parseaddr

APP_NAME = "QQ邮箱附件转发助手"
VERSION = "1.0.0"
ROOT = Path(os.environ.get("LOCALAPPDATA", str(Path(__file__).resolve().parent))) / "QQAttachmentForwarder"
IMAP_HOST, SMTP_HOST = "imap.qq.com", "smtp.qq.com"
RUN_NAME = "QQAttachmentForwarder"
MAX_MESSAGE_BYTES = 40 * 1024 * 1024
LOG = logging.getLogger("forwarder")


def now_text():
    return datetime.now().astimezone().strftime("%Y-%m-%d %H:%M:%S")


def atomic_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + f".{os.getpid()}.{threading.get_ident()}.tmp")
    try:
        with tmp.open("w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def read_json(path, default=None):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {} if default is None else default


def load_config():
    return read_json(ROOT / "config.json")


def protect(text):
    return _dpapi(text.encode("utf-8"), True)


def unprotect(text):
    return _dpapi(text, False).decode("utf-8")


def _dpapi(value, encrypt):
    """Bind the secret to this Windows user; never use LOCAL_MACHINE scope."""
    from ctypes import wintypes

    class Blob(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_ubyte))]

    data = value if encrypt else base64.b64decode(value, validate=True)
    buf = ctypes.create_string_buffer(data)
    source = Blob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_ubyte)))
    result = Blob()
    crypt = ctypes.WinDLL("crypt32", use_last_error=True)
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    fn = crypt.CryptProtectData if encrypt else crypt.CryptUnprotectData
    fn.argtypes = [ctypes.POINTER(Blob), ctypes.c_void_p, ctypes.c_void_p,
                   ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(Blob)]
    fn.restype = wintypes.BOOL
    kernel.LocalFree.argtypes = [ctypes.c_void_p]
    kernel.LocalFree.restype = ctypes.c_void_p
    if not fn(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(result)):
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        out = ctypes.string_at(result.pbData, result.cbData)
        return base64.b64encode(out).decode("ascii") if encrypt else out
    finally:
        kernel.LocalFree(result.pbData)


def validate(qq, target, secret, interval):
    local = r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+"
    if not re.fullmatch(local + r"@(qq\.com|foxmail\.com)", qq, re.I):
        raise ValueError("请填写完整的 QQ 邮箱地址，例如 123456@qq.com。")
    if not re.fullmatch(local + r"@mail\.grokbot\.com", target, re.I):
        raise ValueError("请填写完整的 Grokbot 收件地址，例如 你的专属地址@mail.grokbot.com。")
    if not re.fullmatch(r"[A-Za-z]{16}", secret):
        raise ValueError("请填写 QQ 邮箱生成的 16 位字母授权码（不是 QQ 登录密码）。")
    if not 30 <= interval <= 3600:
        raise ValueError("检查间隔请设为 30～3600 秒。")


class WorkerLock:
    def __init__(self):
        self.file = None

    def acquire(self):
        import msvcrt
        ROOT.mkdir(parents=True, exist_ok=True)
        fd = os.open(str(ROOT / "worker.lock"), os.O_RDWR | os.O_CREAT)
        self.file = os.fdopen(fd, "r+b")
        if os.fstat(fd).st_size == 0:
            self.file.write(b"0")
            self.file.flush()
        self.file.seek(0)
        try:
            msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
            return True
        except OSError:
            self.file.close()
            self.file = None
            return False

    def release(self):
        if self.file:
            import msvcrt
            self.file.seek(0)
            msvcrt.locking(self.file.fileno(), msvcrt.LK_UNLCK, 1)
            self.file.close()
            self.file = None


def worker_running():
    lock = WorkerLock()
    acquired = lock.acquire()
    if acquired:
        lock.release()
    return not acquired


def scope_key(config):
    return hashlib.sha256((config["qq"].lower() + "\n" + config["target"].lower()).encode()).hexdigest()


def database():
    ROOT.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(ROOT / "state.sqlite3", timeout=10)
    db.row_factory = sqlite3.Row
    db.executescript("""
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS anchors (
            scope TEXT PRIMARY KEY, validity TEXT NOT NULL, last_uid INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS jobs (
            scope TEXT NOT NULL, validity TEXT NOT NULL, uid INTEGER NOT NULL,
            state TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
            next_try REAL NOT NULL DEFAULT 0, detail TEXT NOT NULL DEFAULT '',
            updated TEXT NOT NULL DEFAULT '', PRIMARY KEY(scope,validity,uid));
    """)
    return db


def mark(db, scope, validity, uid, state, detail="", wait=0):
    with db:
        db.execute("UPDATE jobs SET state=?,detail=?,updated=?,next_try=? "
                   "WHERE scope=? AND validity=? AND uid=?",
                   (state, detail, now_text(), time.time() + wait, scope, validity, uid))
    if state in ("blocked", "uncertain", "retry"):
        LOG.warning("UID %s: %s", uid, detail)
    elif state == "sent":
        LOG.info("UID %s: QQ 发信服务器已接收转发请求", uid)


def safe_error(exc):
    if isinstance(exc, smtplib.SMTPAuthenticationError):
        return "QQ 发信认证失败，请检查授权码和 SMTP 服务。"
    if isinstance(exc, imaplib.IMAP4.error):
        return "QQ 收信连接或认证失败，请检查 IMAP 服务、授权码及网络。"
    if isinstance(exc, smtplib.SMTPResponseException):
        return f"QQ 发信服务器返回错误 {exc.smtp_code}，请在 QQ 邮箱检查发信限制或退信。"
    if isinstance(exc, smtplib.SMTPRecipientsRefused):
        return "收件地址被发信服务器拒绝，请核对完整 Grokbot 邮箱地址。"
    if isinstance(exc, ssl.SSLError):
        return "加密连接失败，请检查系统时间及网络。"
    if isinstance(exc, (OSError, smtplib.SMTPServerDisconnected)):
        return "网络连接失败或中断，稍后重试。"
    if isinstance(exc, ValueError):
        return str(exc)
    return f"操作未完成（{type(exc).__name__}），请查看日志或重新启用。"


def connect_imap(config, secret):
    imap = imaplib.IMAP4_SSL(IMAP_HOST, 993, ssl_context=ssl.create_default_context(), timeout=30)
    try:
        imap.login(config["qq"], secret)
        if b"ID" in imap.capabilities or "ID" in imap.capabilities:
            # imaplib has no public ID method; QQ can use ID to identify a client.
            imaplib.Commands.setdefault("ID", ("AUTH", "SELECTED"))
            with suppress(imaplib.IMAP4.error):
                imap._simple_command("ID", '("name" "QQAttachmentForwarder" "version" "1.0.0")')
        typ, _ = imap.select("INBOX", readonly=True)
        if typ != "OK":
            raise ValueError("无法只读打开 QQ 收件箱。")
        return imap
    except Exception:
        with suppress(Exception):
            imap.logout()
        raise


def connect_smtp(config, secret):
    smtp = smtplib.SMTP_SSL(SMTP_HOST, 465, timeout=30, context=ssl.create_default_context())
    try:
        smtp.login(config["qq"], secret)
        return smtp
    except Exception:
        with suppress(Exception):
            smtp.close()
        raise


def response_number(imap, name):
    values = imap.response(name)[1] or []
    for value in values:
        if value and re.fullmatch(rb"\d+", value):
            return int(value)
    return None


def ensure_anchor(db, imap, scope):
    validity = response_number(imap, "UIDVALIDITY")
    if validity is None:
        raise ValueError("QQ 未返回稳定的邮件编号信息，已停止本轮处理。")
    validity = str(validity)
    row = db.execute("SELECT * FROM anchors WHERE scope=?", (scope,)).fetchone()
    if row and row["validity"] == validity:
        return validity
    uidnext = response_number(imap, "UIDNEXT")
    if uidnext is None:
        typ, data = imap.uid("SEARCH", None, "ALL")
        if typ != "OK":
            raise ValueError("无法建立新邮件起点，请稍后重新启用。")
        last = max([int(x) for x in (data[0] or b"").split()] or [0])
    else:
        last = uidnext - 1
    with db:
        if row:
            db.execute("UPDATE jobs SET state='blocked',detail=?,updated=? WHERE scope=? "
                       "AND state IN ('pending','retry')",
                       ("QQ 邮箱编号已重建，旧任务需人工核对。", now_text(), scope))
        db.execute("INSERT OR REPLACE INTO anchors VALUES (?,?,?)", (scope, validity, last))
    if row:
        LOG.warning("QQ 邮箱编号发生变化，已重新建立起点，旧任务需人工核对。")
    else:
        LOG.info("首次启用已建立新邮件起点，跳过已有邮件。")
    return validity


def discover(db, imap, scope, validity):
    row = db.execute("SELECT last_uid FROM anchors WHERE scope=?", (scope,)).fetchone()
    last = row[0]
    typ, data = imap.uid("SEARCH", None, "UID", f"{last + 1}:*")
    if typ != "OK":
        raise ValueError("本轮查询新邮件失败，下轮重试。")
    # IMAP n:* also matches the current highest UID when n exceeds it.
    uids = sorted({int(x) for x in (data[0] or b"").split() if int(x) > last})
    with db:
        for uid in uids:
            db.execute("INSERT OR IGNORE INTO jobs(scope,validity,uid,updated) VALUES(?,?,?,?)",
                       (scope, validity, uid, now_text()))
        if uids:
            db.execute("UPDATE anchors SET last_uid=? WHERE scope=?", (uids[-1], scope))


def attachment_parts(message):
    result = []

    def visit(part):
        disposition = part.get_content_disposition()
        filename = part.get_filename()
        # Inline signature images do not trigger a forward.
        if disposition == "attachment" or (filename and disposition != "inline"):
            result.append(part)
            return  # Keep attached .eml files whole; do not duplicate their contents.
        if part.is_multipart():
            for child in part.iter_parts():
                visit(child)

    visit(message)
    return result


def header_text(message, name, limit=500):
    return re.sub(r"[\r\n\x00]+", " ", str(message.get(name, "")))[:limit]


def build_forward(raw, config, validity, uid):
    original = BytesParser(policy=policy.default).parsebytes(raw)
    if original.get("X-QQ-Attachment-Forwarder") or parseaddr(str(original.get("From", "")))[1].lower() == config["target"].lower():
        return None  # Do not feed our own forwarded messages or bot replies back into the bot.
    parts = attachment_parts(original)
    if not parts:
        return None
    message = EmailMessage(policy=policy.SMTP)
    message["From"] = config["qq"]
    message["To"] = config["target"]
    message["Subject"] = "转发：" + (header_text(original, "Subject", 250) or "（无主题）")
    message["Date"] = formatdate(localtime=True)
    key = hashlib.sha256(f"{scope_key(config)}:{validity}:{uid}".encode()).hexdigest()[:40]
    message["Message-ID"] = f"<qqaf.{key}@qq.com>"
    message["Auto-Submitted"] = "auto-generated"
    message["X-QQ-Attachment-Forwarder"] = VERSION
    body = original.get_body(preferencelist=("plain",))
    body_text = ""
    if body is not None:
        with suppress(Exception):
            body_text = body.get_content()
    if not body_text:
        body_text = "（原邮件没有纯文本正文，请以附件内容为准。）"
    message.set_content(
        "此邮件由 QQ 邮箱附件转发助手自动转发。\n"
        f"原发件人：{header_text(original, 'From')}\n"
        f"原收件时间/日期：{header_text(original, 'Date')}\n"
        f"原主题：{header_text(original, 'Subject')}\n\n" + body_text,
        cte="base64")
    message.make_mixed()
    for part in parts:
        attached = copy.deepcopy(part)
        if attached.get_content_disposition() != "attachment":
            if "Content-Disposition" in attached:
                del attached["Content-Disposition"]
            attached.add_header("Content-Disposition", "attachment", filename=part.get_filename() or "attachment")
        message.attach(attached)
    return message.as_bytes(policy=policy.SMTP)


def fetch_raw(imap, uid):
    typ, data = imap.uid("FETCH", str(uid), "(RFC822.SIZE)")
    if typ != "OK":
        raise ValueError("读取邮件大小失败，下轮重试。")
    meta = b" ".join(x if isinstance(x, bytes) else x[0] for x in data if x is not None)
    size = re.search(rb"RFC822\.SIZE (\d+)", meta)
    if size and int(size[1]) > MAX_MESSAGE_BYTES:
        raise Oversized("原邮件超过本工具 40 MiB 处理上限，请人工处理。")
    typ, data = imap.uid("FETCH", str(uid), "(BODY.PEEK[])")
    if typ != "OK":
        raise ValueError("读取邮件失败，下轮重试。")
    raw = next((x[1] for x in data if isinstance(x, tuple) and isinstance(x[1], bytes)), None)
    if raw is not None and len(raw) > MAX_MESSAGE_BYTES:
        raise Oversized("原邮件超过本工具 40 MiB 处理上限，请人工处理。")
    return raw


class Oversized(Exception):
    pass


def process_job(db, imap, config, secret, job):
    scope, validity, uid = job["scope"], job["validity"], job["uid"]
    smtp = None
    with db:
        db.execute("UPDATE jobs SET attempts=attempts+1 WHERE scope=? AND validity=? AND uid=?",
                   (scope, validity, uid))
    try:
        raw = fetch_raw(imap, uid)
        if raw is None:
            mark(db, scope, validity, uid, "skipped", "邮件已被移走或删除。")
            return
        message = build_forward(raw, config, validity, uid)
        if message is None:
            mark(db, scope, validity, uid, "skipped", "无普通附件，或为本工具转发的邮件/目标地址回信。")
            return
        if len(message) > MAX_MESSAGE_BYTES:
            raise Oversized("转发邮件超过本工具 40 MiB 处理上限，请人工处理。")
        smtp = connect_smtp(config, secret)
        advertised = smtp.esmtp_features.get("size", "")
        if advertised.isdigit() and len(message) > int(advertised):
            raise Oversized("转发邮件超过 QQ 发信服务器公布的大小上限，请人工处理。")
        if not load_config().get("enabled") or (ROOT / "stop.flag").exists():
            return
        # Persist before SMTP DATA: a crash at this point must not silently resend.
        mark(db, scope, validity, uid, "sending")
        try:
            smtp.sendmail(config["qq"], [config["target"]], message)
        except (smtplib.SMTPResponseException, smtplib.SMTPRecipientsRefused) as exc:
            code = getattr(exc, "smtp_code", None)
            if code is None:
                code = max((item[0] for item in exc.recipients.values()), default=550)
            mark(db, scope, validity, uid, "retry" if code < 500 else "blocked",
                 safe_error(exc), wait=min(3600, 60 * 2 ** min(job["attempts"], 6)))
        except Exception:
            mark(db, scope, validity, uid, "uncertain", "发信连接中断，投递结果未确认。请先检查 Grokbot 收件，再决定是否重试。")
        else:
            mark(db, scope, validity, uid, "sent", "QQ 发信服务器已接收；最终收件请在 Grokbot 核对。")
    except Oversized as exc:
        mark(db, scope, validity, uid, "blocked", str(exc))
    except Exception as exc:
        mark(db, scope, validity, uid, "retry", safe_error(exc),
             wait=min(3600, 60 * 2 ** min(job["attempts"], 6)))
    finally:
        if smtp:
            with suppress(Exception):
                smtp.quit()
            with suppress(Exception):
                smtp.close()


def status(message, **extras):
    atomic_json(ROOT / "status.json", {"time": now_text(), "text": message, **extras})


def configure_logging():
    ROOT.mkdir(parents=True, exist_ok=True)
    handler = RotatingFileHandler(ROOT / "forwarder.log", maxBytes=1024 * 1024, backupCount=3, encoding="utf-8")
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    LOG.setLevel(logging.INFO)
    LOG.addHandler(handler)


def run_worker():
    lock = WorkerLock()
    if not lock.acquire():
        return
    configure_logging()
    try:
        config = load_config()
        if not config.get("enabled"):
            return
        secret = unprotect(config["secret"])
        validate(config["qq"], config["target"], secret, config["interval"])
        scope = scope_key(config)
        with closing(database()) as db:
            with db:
                db.execute("UPDATE jobs SET state='uncertain',detail=?,updated=? WHERE state='sending'",
                           ("上次发送时程序退出，结果未确认。请先检查收件，再决定是否重试。", now_text()))
            LOG.info("后台监测启动，间隔 %s 秒。", config["interval"])
            while load_config().get("enabled") and not (ROOT / "stop.flag").exists():
                imap = None
                try:
                    imap = connect_imap(config, secret)
                    validity = ensure_anchor(db, imap, scope)
                    discover(db, imap, scope, validity)
                    jobs = db.execute("SELECT * FROM jobs WHERE scope=? AND validity=? "
                                      "AND state IN ('pending','retry') AND next_try<=? ORDER BY uid LIMIT 20",
                                      (scope, validity, time.time())).fetchall()
                    for job in jobs:
                        if not load_config().get("enabled") or (ROOT / "stop.flag").exists():
                            break
                        process_job(db, imap, config, secret, job)
                    status("本轮检查完成，等待新邮件。")
                except Exception as exc:
                    detail = safe_error(exc)
                    LOG.warning(detail)
                    status(detail)
                finally:
                    if imap:
                        with suppress(Exception):
                            imap.logout()
                pending = db.execute("SELECT COUNT(*) FROM jobs WHERE scope=? AND state='pending'", (scope,)).fetchone()[0]
                wait = 3 if pending else config["interval"]
                for _ in range(wait):
                    if (ROOT / "stop.flag").exists() or not load_config().get("enabled"):
                        break
                    time.sleep(1)
        status("后台监测已停止。")
        LOG.info("后台监测停止。")
    except Exception as exc:
        LOG.error(safe_error(exc))
        status(safe_error(exc))
    finally:
        lock.release()


def executable_command(mode):
    if getattr(sys, "frozen", False):
        return [sys.executable, mode]
    pythonw = Path(sys.executable).with_name("pythonw.exe")
    return [str(pythonw if pythonw.exists() else sys.executable), str(Path(__file__).resolve()), mode]


def set_autostart(enabled):
    import winreg
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run") as key:
        if enabled:
            winreg.SetValueEx(key, RUN_NAME, 0, winreg.REG_SZ, subprocess.list2cmdline(executable_command("--worker")))
        else:
            with suppress(FileNotFoundError):
                winreg.DeleteValue(key, RUN_NAME)


def stop_worker():
    config = load_config()
    if config:
        config["enabled"] = False
        atomic_json(ROOT / "config.json", config)
    (ROOT / "stop.flag").parent.mkdir(parents=True, exist_ok=True)
    (ROOT / "stop.flag").touch()
    deadline = time.monotonic() + 95
    while worker_running():
        if time.monotonic() > deadline:
            raise ValueError("后台仍在结束当前网络操作，请稍后再试。")
        time.sleep(0.25)


def start_worker():
    (ROOT / "stop.flag").unlink(missing_ok=True)
    subprocess.Popen(executable_command("--worker"), creationflags=subprocess.CREATE_NO_WINDOW,
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def setup_gui():
    import tkinter as tk
    from tkinter import ttk, messagebox
    import webbrowser

    root = tk.Tk()
    root.title(f"{APP_NAME} · {VERSION}")
    root.geometry("750x690")
    root.minsize(650, 520)
    root.configure(bg="#f3f5f9")
    style = ttk.Style(root)
    style.theme_use("clam")
    style.configure("TFrame", background="#f3f5f9")
    style.configure("TLabel", background="#f3f5f9", font=("Microsoft YaHei UI", 10))
    style.configure("TButton", font=("Microsoft YaHei UI", 10), padding=(12, 8))
    style.configure("TCheckbutton", background="#f3f5f9", font=("Microsoft YaHei UI", 10))
    style.configure("TEntry", padding=7, font=("Microsoft YaHei UI", 10))
    style.configure("Title.TLabel", font=("Microsoft YaHei UI", 20, "bold"), foreground="#17243c")
    style.configure("Muted.TLabel", foreground="#58677c")
    outer = ttk.Frame(root)
    outer.pack(fill="both", expand=True)
    canvas = tk.Canvas(outer, background="#f3f5f9", highlightthickness=0)
    scrollbar = ttk.Scrollbar(outer, orient="vertical", command=canvas.yview)
    scrollbar.pack(side="right", fill="y")
    canvas.pack(side="left", fill="both", expand=True)
    canvas.configure(yscrollcommand=scrollbar.set)
    frame = ttk.Frame(canvas, padding=26)
    canvas_window = canvas.create_window((0, 0), window=frame, anchor="nw")
    frame.bind("<Configure>", lambda event: canvas.configure(scrollregion=canvas.bbox("all")))
    canvas.bind("<Configure>", lambda event: canvas.itemconfigure(canvas_window, width=event.width))
    root.bind("<MouseWheel>", lambda event: canvas.yview_scroll(-int(event.delta / 120), "units"))
    frame.columnconfigure(1, weight=1)
    config = load_config()
    qq = tk.StringVar(value=config.get("qq", ""))
    target = tk.StringVar(value=config.get("target", ""))
    secret_var = tk.StringVar()
    interval = tk.StringVar(value=str(config.get("interval", 60)))
    startup = tk.BooleanVar(value=config.get("startup", True))
    info = tk.StringVar(value="填写下面三项，然后点击「保存并启用」。")
    worker_info = tk.StringVar()
    totals = tk.StringVar()
    events = queue.Queue()
    busy = False
    buttons = []

    ttk.Label(frame, text="QQ 收附件，自动转到 Grokbot", style="Title.TLabel", wraplength=650).grid(row=0, column=0, columnspan=3, sticky="w")
    ttk.Label(frame, text="只处理新收到的普通文件附件 · QQ 保留原件 · 电脑开机联网时运行", style="Muted.TLabel").grid(row=1, column=0, columnspan=3, sticky="w", pady=(8, 23))

    def entry(row, title, variable, show=None):
        ttk.Label(frame, text=title).grid(row=row, column=0, sticky="w", pady=7, padx=(0, 18))
        field = ttk.Entry(frame, textvariable=variable, show=show or "")
        field.grid(row=row, column=1, columnspan=2, sticky="ew", pady=7)
        return field

    entry(2, "QQ 邮箱", qq)
    entry(3, "Grokbot 收件地址", target)
    ttk.Label(frame, text="填写完整地址：你的专属地址@mail.grokbot.com", style="Muted.TLabel").grid(row=4, column=1, columnspan=2, sticky="w")
    entry(5, "QQ 邮箱授权码", secret_var, "●")
    ttk.Label(frame, text="16 位授权码；已配置后留空即可沿用。无需填写 Grokbot 密码。", style="Muted.TLabel").grid(row=6, column=1, columnspan=2, sticky="w", pady=(0, 4))
    entry(7, "检查间隔（秒）", interval)
    ttk.Checkbutton(frame, text="Windows 登录后自动在后台运行", variable=startup).grid(row=8, column=1, columnspan=2, sticky="w", pady=(10, 12))

    def launch(fn):
        nonlocal busy
        if busy:
            return
        busy = True
        for button in buttons:
            button.configure(state="disabled")
        def task():
            try:
                events.put((True, fn()))
            except Exception as exc:
                events.put((False, safe_error(exc)))
        threading.Thread(target=task, daemon=True).start()

    def save():
        try:
            old = load_config()
            secret = re.sub(r"\s+", "", secret_var.get())
            if not secret and old.get("secret") and old.get("qq", "").lower() == qq.get().strip().lower():
                secret = unprotect(old["secret"])
            settings = {"qq": qq.get().strip(), "target": target.get().strip(),
                        "interval": int(interval.get()), "startup": startup.get()}
            validate(settings["qq"], settings["target"], secret, settings["interval"])
        except Exception as exc:
            messagebox.showerror("请检查配置", safe_error(exc), parent=root)
            return
        info.set("正在验证 QQ 连接并建立新邮件起点，不会发送测试邮件……")
        def apply():
            stop_worker()
            imap, smtp = None, None
            try:
                imap = connect_imap(settings, secret)
                smtp = connect_smtp(settings, secret)
                with closing(database()) as db:
                    ensure_anchor(db, imap, scope_key(settings))
            finally:
                if smtp:
                    with suppress(Exception):
                        smtp.quit()
                if imap:
                    with suppress(Exception):
                        imap.logout()
            settings.update(secret=protect(secret), enabled=True)
            # Enable config only after autorun registration succeeds.
            set_autostart(settings["startup"])
            atomic_json(ROOT / "config.json", settings)
            start_worker()
            return "已启用。请给 QQ 发一封带文件附件的新邮件，在 Grokbot 核对收件。"
        launch(apply)

    def pause():
        info.set("正在停止；当前网络操作结束后生效……")
        def action():
            set_autostart(False)
            stop_worker()
            return "已停止转发，并关闭开机自动运行。再次点击「保存并启用」可恢复。"
        launch(action)

    def retry():
        saved = load_config()
        if not saved.get("qq"):
            return
        with closing(database()) as db:
            scope = scope_key(saved)
            uncertain = db.execute("SELECT COUNT(*) FROM jobs WHERE scope=? AND state='uncertain'", (scope,)).fetchone()[0]
        if uncertain and not messagebox.askyesno("存在发送结果未确认的邮件", "请先在 Grokbot 核对收件。重试可能造成重复收件。\n\n确认要重试未处理及结果未确认的邮件吗？", parent=root):
            return
        def action():
            stop_worker()
            with closing(database()) as db, db:
                db.execute("UPDATE jobs SET state='pending',next_try=0,detail='' WHERE scope=? "
                           "AND validity=(SELECT validity FROM anchors WHERE scope=?) "
                           "AND state IN ('retry','blocked','uncertain')", (scope, scope))
            # Leave monitoring stopped until the user explicitly enables it again.
            return "已将异常邮件加入重试队列。点击「保存并启用」恢复处理。"
        launch(action)

    controls = ttk.Frame(frame)
    controls.grid(row=9, column=0, columnspan=3, sticky="w", pady=6)
    for label, command in [("保存并启用", save), ("停止转发", pause), ("重试异常邮件", retry)]:
        button = ttk.Button(controls, text=label, command=command)
        button.pack(side="left", padx=(0, 9))
        buttons.append(button)
    ttk.Separator(frame).grid(row=10, column=0, columnspan=3, sticky="ew", pady=(17, 13))
    ttk.Label(frame, textvariable=info, wraplength=680, foreground="#174d7b").grid(row=11, column=0, columnspan=3, sticky="w")
    ttk.Label(frame, textvariable=worker_info, wraplength=680, style="Muted.TLabel").grid(row=12, column=0, columnspan=3, sticky="w", pady=(12, 4))
    ttk.Label(frame, textvariable=totals, style="Muted.TLabel").grid(row=13, column=0, columnspan=3, sticky="w")

    footer = ttk.Frame(frame)
    footer.grid(row=14, column=0, columnspan=3, sticky="w", pady=(16, 8))
    ttk.Button(footer, text="打开 QQ 邮箱设置", command=lambda: webbrowser.open("https://mail.qq.com/")).pack(side="left", padx=(0, 9))
    ttk.Button(footer, text="查看运行日志", command=lambda: os.startfile(str(ROOT))).pack(side="left")
    ttk.Label(frame, text="首次启用跳过已有邮件；关机期间的新邮件会在恢复运行后补处理。\n超大附件下载链接不等于文件附件；关闭本窗口不会停止后台转发。\n授权码通过 Windows 账户加密保存，只存于本机。", style="Muted.TLabel", wraplength=680).grid(row=15, column=0, columnspan=3, sticky="w", pady=(8, 0))

    def refresh():
        nonlocal busy
        try:
            while True:
                ok, text = events.get_nowait()
                info.set(text)
                busy = False
                for button in buttons:
                    button.configure(state="normal")
                if ok:
                    secret_var.set("")
                else:
                    messagebox.showerror("操作未完成", text, parent=root)
        except queue.Empty:
            pass
        try:
            saved = load_config()
            current = read_json(ROOT / "status.json")
            running = worker_running()
            worker_info.set(("后台运行中" if running else "后台未运行") + (" ｜ " + current.get("time", "") + " " + current.get("text", "") if current else ""))
            if saved.get("qq"):
                with closing(database()) as db:
                    rows = db.execute("SELECT state,COUNT(*) n FROM jobs WHERE scope=? GROUP BY state", (scope_key(saved),)).fetchall()
                counts = {r["state"]: r["n"] for r in rows}
                totals.set(f"已提交转发 {counts.get('sent', 0)} 封 ｜ 无附件/已移走 {counts.get('skipped', 0)} 封 ｜ 待处理 {sum(counts.get(x, 0) for x in ('pending', 'retry', 'sending'))} 封 ｜ 需核对 {sum(counts.get(x, 0) for x in ('blocked', 'uncertain'))} 封")
            else:
                totals.set("尚未配置；不会读取或发送邮件。")
        except Exception:
            worker_info.set("暂时无法读取运行状态，请查看本机日志。")
        root.after(1500, refresh)

    def close():
        if busy:
            messagebox.showinfo("正在处理", "请等待当前操作完成后再关闭窗口。", parent=root)
            return
        root.destroy()

    root.protocol("WM_DELETE_WINDOW", close)
    root.update_idletasks()
    root.geometry(f"{min(770, root.winfo_screenwidth() - 80)}x{min(760, root.winfo_screenheight() - 100)}")
    refresh()
    if "--ui-smoke-test" in sys.argv:
        root.after(1200, root.destroy)
    root.mainloop()


def main():
    parser = argparse.ArgumentParser(description=APP_NAME)
    parser.add_argument("--worker", action="store_true", help="后台监测")
    parser.add_argument("--ui-smoke-test", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    ROOT.mkdir(parents=True, exist_ok=True)
    if args.worker:
        run_worker()
    else:
        try:
            setup_gui()
        except Exception as exc:
            ctypes.windll.user32.MessageBoxW(None, safe_error(exc), APP_NAME, 0x10)


if __name__ == "__main__":
    main()
