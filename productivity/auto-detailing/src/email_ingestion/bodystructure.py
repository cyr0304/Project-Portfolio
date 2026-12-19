"""Bounded IMAP BODYSTRUCTURE parser, including counted literals and RFC2231 names."""
import re
from dataclasses import dataclass
from email.message import Message
from email.header import decode_header, make_header
from ..errors import IntakeError


def flatten_response(items):
    result = bytearray()
    for item in items or []:
        if isinstance(item, tuple):
            result.extend(item[0]); result.extend(b'\r\n'); result.extend(item[1])
        elif isinstance(item, bytes):
            result.extend(item)
    if len(result) > 1024 * 1024:
        raise IntakeError('MIME_METADATA_TOO_LARGE')
    return bytes(result)


def parse_structure(raw):
    match = re.search(rb'\bBODYSTRUCTURE\s+(\()', raw, re.I)
    if not match:
        raise IntakeError('MIME_STRUCTURE_MISSING')
    pos = match.start(1)
    def ws():
        nonlocal pos
        while pos < len(raw) and raw[pos:pos+1].isspace(): pos += 1
    def value(depth=0):
        nonlocal pos
        if depth > 24: raise IntakeError('MIME_NESTING_TOO_DEEP')
        ws()
        if pos >= len(raw): raise IntakeError('MIME_STRUCTURE_TRUNCATED')
        ch = raw[pos:pos+1]
        if ch == b'(':
            pos += 1; arr = []
            while True:
                ws()
                if pos >= len(raw): raise IntakeError('MIME_STRUCTURE_TRUNCATED')
                if raw[pos:pos+1] == b')': pos += 1; return arr
                arr.append(value(depth+1))
                if len(arr) > 2000: raise IntakeError('MIME_TOO_MANY_FIELDS')
        if ch == b'"':
            pos += 1; b = bytearray()
            while pos < len(raw):
                c = raw[pos:pos+1]; pos += 1
                if c == b'"': return b.decode('utf-8', errors='replace')
                if c == b'\\':
                    if pos >= len(raw): break
                    c = raw[pos:pos+1]; pos += 1
                b.extend(c)
            raise IntakeError('MIME_QUOTE_TRUNCATED')
        if ch == b'{':
            m = re.match(rb'\{(\d+)\+?\}\r\n', raw[pos:])
            if not m: raise IntakeError('MIME_LITERAL_INVALID')
            length = int(m.group(1)); pos += m.end()
            if pos+length > len(raw): raise IntakeError('MIME_LITERAL_TRUNCATED')
            b = raw[pos:pos+length]; pos += length
            return b.decode('utf-8', errors='replace')
        start = pos
        while pos < len(raw) and raw[pos:pos+1] not in b' ()\r\n': pos += 1
        if start == pos: raise IntakeError('MIME_TOKEN_INVALID')
        atom = raw[start:pos].decode('ascii', errors='replace')
        return None if atom.upper() == 'NIL' else atom
    return value()


@dataclass
class Part:
    section: str
    filename: str
    encoding: str
    encoded_size: int
    mime_type: str


def params_header(base, params):
    result = base
    if isinstance(params, list):
        if len(params) % 2: raise IntakeError('MIME_PARAMETERS_INVALID')
        for k, v in zip(params[::2], params[1::2]):
            if not isinstance(k, str) or not isinstance(v, str): continue
            if not re.fullmatch(r'[A-Za-z0-9_*.-]+', k) or '\r' in v or '\n' in v:
                raise IntakeError('MIME_PARAMETERS_INVALID')
            result += '; ' + k + '="' + v.replace('\\', '\\\\').replace('"','\\"') + '"'
    return result


def attachment_parts(tree, prefix=''):
    if not isinstance(tree, list) or not tree: raise IntakeError('MIME_STRUCTURE_INVALID')
    if isinstance(tree[0], list):
        for i, child in enumerate(tree):
            if not isinstance(child, list): break
            yield from attachment_parts(child, f'{prefix}.{i+1}' if prefix else str(i+1))
        return
    if len(tree) < 7: raise IntakeError('MIME_STRUCTURE_INVALID')
    main, sub = str(tree[0]).lower(), str(tree[1]).lower()
    # Never descend into forwarded messages: they may contain unrelated messages.
    if main == 'message': return
    disp_idx = 9 if main == 'text' else 8
    msg = Message()
    msg['Content-Type'] = params_header(main+'/'+sub, tree[2])
    if len(tree)>disp_idx and isinstance(tree[disp_idx],list) and len(tree[disp_idx])>=2:
        d=tree[disp_idx]
        msg['Content-Disposition'] = params_header(str(d[0]), d[1])
    name = msg.get_filename()
    if not name: return
    try: name=str(make_header(decode_header(name)))
    except (ValueError, LookupError): raise IntakeError('MIME_FILENAME_INVALID') from None
    try: size=int(tree[6])
    except (TypeError,ValueError): raise IntakeError('MIME_SIZE_INVALID') from None
    if size < 0: raise IntakeError('MIME_SIZE_INVALID')
    yield Part(prefix or '1', name, str(tree[5]).upper(), size, main+'/'+sub)
