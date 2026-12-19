"""Windows DPAPI (current-user scope), or explicitly configured process environment.

No plaintext-file provider. Setup is interactive on the user's local terminal.
"""
import ctypes
import getpass
import json
import os
import re
from ctypes import wintypes
from dataclasses import dataclass
from email.utils import parseaddr
from pathlib import Path
from ..common import local_path
from ..errors import IntakeError


@dataclass(repr=False)
class Credentials:
    username: str
    auth_code: str

    def __repr__(self):
        return 'Credentials(<redacted>)'


def validate(username, code):
    if parseaddr(username)[1] != username or '@' not in username or not username.isascii():
        raise IntakeError('CREDENTIAL_USERNAME_INVALID')
    if any(c in username for c in '\r\n\x00') or not re.fullmatch(r'[A-Za-z0-9]{16}', code):
        raise IntakeError('QQ_AUTHORIZATION_CODE_MUST_BE_16_CHARACTERS')


def dpapi(data, decrypt=False):
    if os.name != 'nt':
        raise IntakeError('WINDOWS_DPAPI_UNAVAILABLE')
    class Blob(ctypes.Structure):
        _fields_ = [('size', wintypes.DWORD), ('data', ctypes.POINTER(ctypes.c_ubyte))]
    buf = ctypes.create_string_buffer(data)
    src = Blob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_ubyte)))
    dst = Blob()
    lib = ctypes.WinDLL('crypt32', use_last_error=True)
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.LocalFree.argtypes = [ctypes.c_void_p]
    kernel.LocalFree.restype = ctypes.c_void_p
    if decrypt:
        f = lib.CryptUnprotectData
        f.argtypes = [ctypes.POINTER(Blob), ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(Blob)]
        ok = f(ctypes.byref(src), None, None, None, None, 1, ctypes.byref(dst))
    else:
        f = lib.CryptProtectData
        f.argtypes = [ctypes.POINTER(Blob), wintypes.LPCWSTR, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(Blob)]
        ok = f(ctypes.byref(src), 'Auto-Detailing-AI QQ IMAP', None, None, None, 1, ctypes.byref(dst))
    if not ok:
        raise IntakeError('DPAPI_DECRYPT_FAILED' if decrypt else 'DPAPI_ENCRYPT_FAILED')
    try:
        return ctypes.string_at(dst.data, dst.size)
    finally:
        kernel.LocalFree(ctypes.cast(dst.data, ctypes.c_void_p))


def load_credentials(c, root):
    provider = c['credentials']['provider']
    if provider == 'windows_dpapi':
        p = local_path(root, c['credentials']['encrypted_file'])
        if not p.is_file():
            raise IntakeError('LOCAL_CREDENTIALS_NOT_CONFIGURED')
        try:
            v = json.loads(dpapi(p.read_bytes(), decrypt=True).decode('utf-8'))
            username, code = v['username'], v['auth_code']
        except IntakeError:
            raise
        except (OSError, ValueError, KeyError):
            raise IntakeError('LOCAL_CREDENTIALS_INVALID') from None
    else:
        username = os.environ.get('AUTODETAIL_IMAP_USERNAME', '')
        code = os.environ.get('AUTODETAIL_IMAP_AUTH_CODE', '')
        if not username or not code:
            raise IntakeError('LOCAL_CREDENTIALS_NOT_CONFIGURED')
    validate(username, code)
    return Credentials(username, code)


def setup_credentials(c, root):
    import sys
    if not sys.stdin.isatty():
        raise IntakeError('RUN_CREDENTIAL_SETUP_IN_LOCAL_INTERACTIVE_TERMINAL')
    username = input('完整QQ邮箱地址（仅保存在本机加密配置）：').strip()
    code = getpass.getpass('QQ邮箱16位授权码（隐藏输入；不是QQ密码）：').strip()
    validate(username, code)
    p = local_path(root, c['credentials']['encrypted_file'])
    blob = dpapi(json.dumps({'username':username, 'auth_code':code}).encode('utf-8'))
    p.parent.mkdir(parents=True, exist_ok=True)
    temporary = p.with_suffix('.tmp')
    temporary.write_bytes(blob)
    os.replace(temporary, p)
    print('已保存当前 Windows 用户专用的 DPAPI 加密配置。未输出授权码。')
