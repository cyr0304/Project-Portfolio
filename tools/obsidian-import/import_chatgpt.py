#!/usr/bin/env python3
"""Import a ChatGPT export into a local Obsidian vault using only Python's standard library."""

import argparse
from collections import Counter, defaultdict, deque
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import sys
import tempfile
from urllib.parse import quote, unquote
from zipfile import BadZipFile, ZipFile


DEFAULT_VAULT = Path.home() / 'Obsidian' / 'Knowledge-Base'
PROTECTED = Path.home() / 'Protected'
STATE = '_迁移/manifest.json'
INDEX = '首页.md'
SHA_TZ = timezone(timedelta(hours=8))
SHARD_NAME = re.compile(r'conversations(?:[-_.]\d+(?:[-_]of[-_]\d+)?)?\.json', re.I)
FILE_ID = re.compile(r'(?:file[-_]|libfile_)[a-zA-Z0-9_-]+')
LOCAL_REF = re.compile(r'sandbox:/mnt/data/(?:[^\s()<>"\]`]|\([^\r\n()]*\))+')
MEMORY_NAME = re.compile(
    r'(?:(?:chatgpt|user|saved|personalization)[-_])?memor(?:y|ies)'
    r'(?:[-_](?:summary|items|export))?\.(?:md|txt|json|html)', re.I
)
MEMORY_FIELDS = {'memory_summary', 'saved_memories', 'memory_items', 'user_memories', 'memories'}
MEMORY_CONTAINERS = {'settings', 'personalization', 'personalization_settings', 'data', 'account', 'user'}
APPENDIX = '## 源会话 JSON\n\n'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def file_digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def json_bytes(value, *, canonical=False):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, sort_keys=canonical,
                      separators=(',', ':') if canonical else None,
                      indent=None if canonical else 2).encode('utf-8', errors='backslashreplace')


def dump(value):
    return json_bytes(value) + b'\n'


def load_json(data):
    def object_from_pairs(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError(f'JSON 对象包含重复字段 {key!r}')
            result[key] = value
        return result

    def invalid_number(value):
        raise ValueError(f'非标准 JSON 数值 {value}')

    return json.loads(data, object_pairs_hook=object_from_pairs, parse_constant=invalid_number)


def clean_name(value, limit=45):
    safe = re.sub(r'[<>:"/\\|?*\x00-\x1f\x7f\ud800-\udfff]', '_', value).strip(' .')[:limit].rstrip(' .')
    return safe or '未命名'


def text_label(value):
    single_line = ' '.join(str(value).splitlines())
    return re.sub(r'([\\`*_{}\[\]()<>#!|&])', r'\\\1', single_line)


def fenced(value, language='text'):
    longest = max((len(run) for run in re.findall(r'~+', value)), default=0)
    fence = '~' * max(3, longest + 1)
    return f'{fence}{language}\n{value}\n{fence}\n'


def clock_time(value):
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        try:
            return datetime.fromtimestamp(value, SHA_TZ).isoformat()
        except (ValueError, OverflowError, OSError):
            pass
    return str(value) if value is not None else '未提供'


def link(label, path):
    return f'[{text_label(label)}]({quote(path, safe="/.")})'


def relative_link(label, source, target):
    relative = os.path.relpath(target, PurePosixPath(source).parent).replace('\\', '/')
    return link(label, relative)


def reparse(path):
    return bool(getattr(path.lstat(), 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
                or path.is_symlink())


class Vault:
    def __init__(self, requested):
        requested = requested.absolute()
        resolved = requested.resolve()
        protected = PROTECTED.resolve()
        if resolved.is_relative_to(protected) or protected.is_relative_to(resolved):
            raise ValueError(f'Vault 路径与受保护目录重叠 {PROTECTED}')
        if requested.exists() and reparse(requested):
            raise ValueError(f'Vault 根目录是重解析点 {requested}')
        requested.parent.mkdir(parents=True, exist_ok=True)
        self.root = requested
        number = 2
        while self.root.exists():
            if not reparse(self.root) and self.root.is_dir():
                if not any(self.root.iterdir()):
                    break
                try:
                    state = self.path(STATE)
                    data = load_json(state.read_bytes()) if state.is_file() else None
                except (OSError, ValueError):
                    data = None
                if as_dict(data).get('format') == 1 and {'conversations', 'imports', 'memory'} <= data.keys():
                    break
            self.root = requested.with_name(f'{requested.name}-{number}')
            number += 1
        self.root.mkdir(exist_ok=True)

    def path(self, relative):
        parts = PurePosixPath(relative).parts
        if not parts or any(part in ('..', '/') or ':' in part or '\\' in part for part in parts):
            raise ValueError(f'非法 Vault 相对路径 {relative!r}')
        path = self.root
        for part in parts:
            path = path / part
            if os.path.lexists(path) and reparse(path):
                raise ValueError(f'Vault 内存在重解析点 {path}')
        return path

    @contextmanager
    def lock(self):
        path = self.path('_迁移/import.lock')
        path.parent.mkdir(exist_ok=True)
        with path.open('ab'):
            pass
        with path.open('r+b') as stream:
            if os.name == 'nt':
                import msvcrt
                msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(stream.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            yield

    def write(self, relative, data, *, replace=False):
        dest = self.path(relative)
        if dest.is_file() and dest.read_bytes() == data:
            return
        dest.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=dest.parent, delete=False) as stream:
            temp = Path(stream.name)
            stream.write(data)
        try:
            if replace:
                os.replace(temp, dest)
            else:
                # The link fails if a file appeared at the destination after our check.
                os.link(temp, dest)
        finally:
            temp.unlink(missing_ok=True)

    def stream_copy(self, archive, info, folder, filename):
        directory = self.path(folder)
        directory.mkdir(parents=True, exist_ok=True)
        fd, temp_name = tempfile.mkstemp(dir=directory)
        temp = Path(temp_name)
        try:
            with os.fdopen(fd, 'wb') as outgoing, archive.open(info, 'r') as incoming:
                shutil.copyfileobj(incoming, outgoing, length=1024 * 1024)
            sha = file_digest(temp)
            relative = f'{folder}/{sha[:20]}--{filename}'
            dest = self.path(relative)
            if not dest.exists():
                os.link(temp, dest)
            elif file_digest(dest) != sha:
                raise ValueError(f'本地附件已变更 {relative}')
            return relative, sha
        finally:
            temp.unlink(missing_ok=True)


def as_dict(value):
    return value if isinstance(value, dict) else {}


def as_list(value):
    return value if isinstance(value, list) else []


def nonempty_string(value):
    return value if isinstance(value, str) and value else None


def walk_fields(value, field_names, location=''):
    if isinstance(value, dict):
        for key, item in value.items():
            key_path = f'{location}/{key.replace("~", "~0").replace("/", "~1")}'
            if key in field_names:
                yield key, item, key_path
            yield from walk_fields(item, field_names, key_path)
    elif isinstance(value, list):
        for index, item in enumerate(value):
            yield from walk_fields(item, field_names, f'{location}/{index}')


class Export:
    def __init__(self, archive, vault, zip_sha):
        self.archive = archive
        self.vault = vault
        self.zip_sha = zip_sha
        self.issues = defaultdict(list)
        self.infos = archive.infolist()
        self.members = {info.filename: info for info in self.infos if not info.is_dir()}
        self.shards = {}
        self.asset_paths = {}
        self.references = []
        self.source = Counter()
        self.library_by_id = {}
        self.library_by_export_id = {}
        self.library_by_name = defaultdict(list)
        for name, total in Counter(i.filename for i in self.infos).items():
            if total > 1:
                self.issues['duplicate_zip_member'].append({'member': name, 'occurrences': total})

    def read_json(self, name):
        try:
            return load_json(self.archive.read(self.members[name]))
        except (ValueError, UnicodeError, BadZipFile, RuntimeError, OSError) as error:
            record = {'member': name, 'error': str(error)}
            try:
                record['quarantine'], _ = self.vault.stream_copy(
                    self.archive, self.members[name], f'_迁移/隔离/{self.zip_sha}',
                    clean_name(PurePosixPath(name).name, 70))
            except (ValueError, BadZipFile, RuntimeError, OSError) as copy_error:
                record['quarantine_error'] = str(copy_error)
            self.issues['unreadable_json'].append(record)
            return None

    def quarantine(self, where, raw, error):
        data = dump(raw)
        path = f'_迁移/隔离/{self.zip_sha}/{digest(where.encode())[:18]}--record.json'
        self.vault.write(path, data)
        self.issues['unparsed_records'].append({'location': where, 'reason': error, 'quarantine': path})

    def conversations(self):
        manifest = self.read_json('export_manifest.json') if 'export_manifest.json' in self.members else {}
        file_map = as_dict(as_dict(manifest).get('logical_files'))
        declared = as_dict(file_map.get('conversations.json'))
        expected = set(filter(nonempty_string, as_list(declared.get('files'))))
        for name in sorted(expected - self.members.keys()):
            self.issues['missing_shards'].append({'member': name})
        declared_count = declared.get('shard_count')
        if isinstance(declared_count, int) and len(expected) != declared_count:
            self.issues['missing_shards'].append({'declared_count': declared_count, 'known_names': len(expected)})
        shards = [i for i in self.infos if not i.is_dir()
                  and (i.filename in expected or SHARD_NAME.fullmatch(PurePosixPath(i.filename).name))]
        if not shards:
            self.issues['missing_shards'].append({'reason': 'ZIP 中未找到对话 JSON 分卷'})
        for info in sorted(shards, key=lambda item: item.filename):
            name = info.filename
            location = name if name not in self.shards else f'{name}@{info.header_offset}'
            self.shards[location] = {'records': 0, 'messages': 0, 'status': 'unreadable'}
            try:
                root = load_json(self.archive.read(info))
            except (ValueError, UnicodeError, BadZipFile, RuntimeError, OSError) as error:
                record = {'member': location, 'error': str(error)}
                try:
                    record['quarantine'], _ = self.vault.stream_copy(
                        self.archive, info, f'_迁移/隔离/{self.zip_sha}', clean_name(PurePosixPath(name).name, 70))
                except (ValueError, BadZipFile, RuntimeError, OSError) as copy_error:
                    record['quarantine_error'] = str(copy_error)
                self.issues['unreadable_json'].append(record)
                continue
            records = as_dict(root).get('conversations') if isinstance(root, dict) else root
            if not isinstance(records, list):
                self.quarantine(location, root, '分卷顶层未包含会话列表')
                continue
            shard = self.shards[location]
            shard.update(status='read', records=len(records))
            for index, record in enumerate(records):
                where = f'{location}#/{index}'
                self.source['records'] += 1
                raw_mapping = as_dict(record).get('mapping')
                mapping = as_dict(raw_mapping)
                count = sum(as_dict(node).get('message') is not None for node in mapping.values())
                self.source['messages'] += count
                shard['messages'] += count
                cid = nonempty_string(as_dict(record).get('conversation_id')) or nonempty_string(as_dict(record).get('id'))
                if not cid or not isinstance(raw_mapping, dict):
                    self.quarantine(where, record, '会话 ID 或节点映射缺失或无效')
                    continue
                yield cid, record, where

    def collect_assets(self):
        names = (as_dict(self.read_json('conversation_asset_file_names.json'))
                 if 'conversation_asset_file_names.json' in self.members else {})
        library = self.read_json('library_files.json') if 'library_files.json' in self.members else []
        for raw in as_list(library):
            item = as_dict(raw)
            lib_id = item.get('id')
            lib_id = as_dict(lib_id).get('id') if isinstance(lib_id, dict) else lib_id
            asset_id, filename = item.get('file_id'), item.get('file_name')
            if nonempty_string(lib_id):
                self.library_by_id[lib_id] = item
            if nonempty_string(asset_id):
                self.library_by_export_id[asset_id] = item
            if nonempty_string(filename):
                self.library_by_name[filename].append(item)

        for info in self.infos:
            member = info.filename
            basename = PurePosixPath(member).name
            if info.is_dir() or not (member in names or FILE_ID.match(basename)):
                continue
            stem = PurePosixPath(basename).stem
            match = re.match(r'file-inline-(libfile_[a-f0-9]+)_', stem)
            lib_id = match.group(1) if match else None
            lib_item = self.library_by_id.get(lib_id, self.library_by_export_id.get(stem, {}))
            original = nonempty_string(names.get(member)) or nonempty_string(lib_item.get('file_name')) or basename
            suffix = PurePosixPath(original.replace('\\', '/')).suffix
            suffix = suffix if re.fullmatch(r'\.[\w-]{1,14}', suffix) else ''
            file_name = clean_name(PurePosixPath(original.replace('\\', '/')).name.removesuffix(suffix)) + suffix
            folder = f'附件/{digest(member.encode())[:20]}'
            try:
                path, sha = self.vault.stream_copy(self.archive, info, folder, file_name)
            except (BadZipFile, RuntimeError, OSError, ValueError) as error:
                self.issues['asset_copy_errors'].append({'member': member, 'reason': str(error)})
                continue
            self.asset_paths[member] = {'path': path, 'sha256': sha, 'name': original,
                                        'size': info.file_size}

        self.asset_lookup = defaultdict(set)
        for member in self.asset_paths:
            base = PurePosixPath(member).name
            for key in (member, base, PurePosixPath(base).stem):
                self.asset_lookup[key].add(member)
            legacy = re.match(r'((?:file[-_])[a-f0-9]{12,})(?:[._-]|$)', base)
            if legacy:
                self.asset_lookup[legacy.group(1)].add(member)
            inline = re.match(r'file-inline-(libfile_[a-f0-9]+)_', base)
            if inline:
                self.asset_lookup[inline.group(1)].add(member)

    def attachment_references(self, cid, nid, message):
        content = message.get('content')
        metadata = as_dict(message.get('metadata'))
        raw_references = []
        attachments = metadata.get('attachments', message.get('attachments', []))
        if attachments is not None and not isinstance(attachments, list):
            self.issues['malformed_attachments'].append({'conversation_id': cid, 'node_id': nid})
        for index, attachment in enumerate(as_list(attachments)):
            item = as_dict(attachment)
            candidates = [item.get(key) for key in ('id', 'file_id', 'library_file_id', 'asset_pointer', 'url')]
            reference = next(filter(nonempty_string, candidates), None)
            raw_references.append((reference, item.get('name'), candidates, f'attachments/{index}'))
        for _, pointer, where in walk_fields(content, {'asset_pointer', 'watermarked_asset_pointer', 'file_id'}):
            if nonempty_string(pointer):
                raw_references.append((pointer, None, [pointer], f'content{where}'))
        for index, part in enumerate(as_list(as_dict(content).get('parts'))):
            if isinstance(part, str):
                for match in LOCAL_REF.finditer(part):
                    pointer = match.group()
                    raw_references.append((pointer, None, [pointer], f'content/parts/{index}@{match.start()}'))
        if isinstance(content, str):
            for match in LOCAL_REF.finditer(content):
                raw_references.append((match.group(), None, [match.group()], f'content@{match.start()}'))

        results = []
        for reference, filename, candidates, field in raw_references:
            members = self.resolve_asset(candidates, message.get('id'), cid)
            result = {'conversation_id': cid, 'node_id': nid, 'message_id': message.get('id'),
                      'field': field, 'reference': reference, 'name': filename}
            if len(members) == 1:
                member = next(iter(members))
                result.update(member=member, path=self.asset_paths[member]['path'], status='linked')
                if not filename:
                    result['name'] = self.asset_paths[member]['name']
            else:
                result.update(status='ambiguous' if members else 'missing')
                if members:
                    result['candidate_members'] = sorted(members)
                self.issues['unresolved_attachments'].append(result)
            results.append(result)
        self.references.extend(results)
        return results

    def resolve_asset(self, candidates, message_id, cid):
        for candidate in filter(nonempty_string, candidates):
            if candidate.startswith('sandbox:/mnt/data/'):
                filename = unquote(candidate.split('/mnt/data/', 1)[1]).rsplit('/', 1)[-1]
                items = self.library_by_name.get(filename, [])
                related = [item for item in items if item.get('origination_message_id') == message_id]
                if not related:
                    related = [item for item in items if item.get('origination_thread_id') == cid]
                matches = {member for item in related for member in self.asset_lookup.get(item.get('file_id'), ())}
            else:
                key = candidate.split('://', 1)[-1]
                lookup = self.library_by_id.get(key, {})
                matches = self.asset_lookup.get(key, set()) or self.asset_lookup.get(lookup.get('file_id'), set())
            if matches:
                return matches
        return set()

    def import_memory(self, sidecars):
        entries = []

        def save(origin, name, data):
            extension = PurePosixPath(name).suffix.lower()
            sha = digest(data)
            stem = clean_name(PurePosixPath(name).stem)
            actual_suffix = extension if extension != '.md' or utf8(data) else '.md.original'
            raw_path = f'Memory/{sha[:20]}--{stem}{actual_suffix}'
            conflict = False

            def preserve(path, body):
                nonlocal conflict
                destination = self.vault.path(path)
                if destination.is_file() and file_digest(destination) != digest(body):
                    candidate = f'_迁移/冲突/{path}'
                    self.vault.write(candidate, body)
                    self.issues['conflicts'].append({'local_path': path, 'incoming_path': candidate,
                                                     'reason': 'Memory 文件已手改'})
                    conflict = True
                else:
                    self.vault.write(path, body)

            preserve(raw_path, data)
            display_path = raw_path
            if extension != '.md':
                display_path = f'Memory/{sha[:20]}--{stem}-查看.md'
                display = f'# {text_label(name)}\n\n{relative_link("原始文件", display_path, raw_path)}\n\n'
                try:
                    display += fenced(data.decode('utf-8-sig'), 'json' if extension == '.json' else 'text')
                except UnicodeError:
                    self.issues['memory_encoding'].append({'source': origin, 'raw_path': raw_path})
                preserve(display_path, display.encode('utf-8'))
            elif actual_suffix != '.md':
                self.issues['memory_encoding'].append({'source': origin, 'raw_path': raw_path})
                display_path = None
            if not conflict:
                entries.append({'source': origin, 'sha256': sha, 'raw_path': raw_path, 'path': display_path})

        for info in self.infos:
            if not info.is_dir() and MEMORY_NAME.fullmatch(PurePosixPath(info.filename).name):
                try:
                    data = self.archive.read(info)
                except (BadZipFile, RuntimeError, OSError) as error:
                    self.issues['memory_read_error'].append({'source': info.filename, 'reason': str(error)})
                    continue
                save(info.filename, PurePosixPath(info.filename).name, data)
        for name in ('user.json', 'user_settings.json', 'account.json', 'personalization.json'):
            if name in self.members:
                root = self.read_json(name)
                for key, item, pointer in memory_fields(root):
                    if isinstance(item, (str, list, dict)) and item:
                        if isinstance(item, str):
                            save(f'{name}#{pointer}', f'{key}.md', item.encode('utf-8', errors='backslashreplace'))
                        else:
                            if not any(entry['source'] == name for entry in entries):
                                save(name, name, self.archive.read(self.members[name]))
                            save(f'{name}#{pointer}', f'{key}.json', dump(item))
        for path in sidecars:
            save(path.name, path.name, path.read_bytes())
        return entries


def memory_fields(value, location=''):
    if isinstance(value, list):
        for index, item in enumerate(value):
            yield from memory_fields(item, f'{location}/{index}')
    elif isinstance(value, dict):
        for key, item in value.items():
            name = key.lower().replace('-', '_')
            pointer = f'{location}/{key}'
            if name in MEMORY_FIELDS:
                yield name, item, pointer
            elif name in MEMORY_CONTAINERS:
                yield from memory_fields(item, pointer)


def utf8(value):
    try:
        value.decode('utf-8-sig')
    except UnicodeError:
        return False
    return True


def graph_order(export, cid, record, location):
    mapping = record['mapping']
    by_parent = defaultdict(list)
    parents = {}

    def issue(nid, reason):
        export.issues['invalid_nodes'].append({'conversation_id': cid, 'location': location,
                                               'node_id': nid, 'reason': reason})

    for nid, raw in mapping.items():
        node = as_dict(raw)
        if not isinstance(raw, dict) or 'message' not in node:
            issue(nid, '节点格式无效或缺少 message 字段')
        parent = node.get('parent')
        if parent is not None and (not isinstance(parent, str) or parent not in mapping):
            issue(nid, '父节点 ID 无效或在源映射中缺失')
            parent = None
        parents[nid] = parent
        by_parent[parent].append(nid)
    if record.get('current_node') is not None and (
            not isinstance(record['current_node'], str) or record['current_node'] not in mapping):
        issue(None, '当前节点在源映射中缺失')

    mainline = set()
    current = record.get('current_node')
    while isinstance(current, str) and current in parents and current not in mainline:
        mainline.add(current)
        current = parents[current]
    queue = deque(by_parent[None])
    visited = set()
    ordered = []
    for seed in (None, *mapping):
        if seed is not None:
            if seed in visited:
                continue
            issue(seed, '节点未连接到根节点，父节点链可能成环')
            queue.append(seed)
        while queue:
            nid = queue.popleft()
            if nid in visited:
                continue
            visited.add(nid)
            ordered.append((nid, nid in mainline))
            queue.extendleft(reversed(by_parent[nid]))
    branchpoints = sum(len(children) > 1 for key, children in by_parent.items() if key is not None)
    return ordered, branchpoints


def content_markdown(content):
    if isinstance(content, str):
        return fenced(content)
    parts = as_dict(content).get('parts')
    if isinstance(parts, list):
        return '\n'.join(fenced(part) if isinstance(part, str) else fenced(json_bytes(part).decode(), 'json')
                         for part in parts)
    thoughts = as_dict(content).get('thoughts')
    if isinstance(thoughts, list):
        blocks = []
        for thought in thoughts:
            item = as_dict(thought)
            text = '\n\n'.join(filter(nonempty_string, (item.get('summary'), item.get('content'))))
            blocks.append(fenced(text) if text else fenced(json_bytes(thought).decode(), 'json'))
        return '\n'.join(blocks)
    text = as_dict(content).get('content')
    if isinstance(text, str):
        return fenced(text)
    return fenced(json_bytes(content).decode(), 'json')


def conversation_data(export, cid, record, location):
    ordered, branchpoints = graph_order(export, cid, record, location)
    refs_by_node = {}
    counts = Counter(nodes=len(ordered), branchpoints=branchpoints)
    for nid, _ in ordered:
        message = as_dict(record['mapping'][nid]).get('message')
        if message is None:
            continue
        counts['messages'] += 1
        if not isinstance(message, dict) or not nonempty_string(message.get('id')) or not nonempty_string(
                as_dict(message.get('author')).get('role')) or 'content' not in message:
            export.issues['invalid_messages'].append({'conversation_id': cid, 'location': location, 'node_id': nid})
        if isinstance(message, dict):
            refs_by_node[nid] = export.attachment_references(cid, nid, message)
    return ordered, counts, refs_by_node


def render_conversation(cid, record, path, ordered, refs_by_node, revision):
    title = nonempty_string(record.get('title')) or '未命名对话'
    lines = [f'# {text_label(title)}', '', f'- 会话 ID `{text_label(cid)}`',
             f'- 创建时间 {clock_time(record.get("create_time"))}',
             f'- 更新时间 {clock_time(record.get("update_time"))}',
             f'- 当前节点 `{text_label(record.get("current_node"))}`',
             f'- 源内容 SHA-256 `{revision["content_sha256"]}`', '', '## 消息', '']
    for nid, on_mainline in ordered:
        node = as_dict(record['mapping'][nid])
        raw_message = node.get('message')
        if raw_message is None:
            continue
        message = as_dict(raw_message)
        role = as_dict(message.get('author')).get('role') or '未知角色'
        time = clock_time(message.get('create_time'))
        lines.extend([f'### {text_label(role)} · {time}', '',
                      f'- 消息 ID `{text_label(message.get("id"))}`',
                      f'- 节点 ID `{text_label(nid)}` · 父节点 `{text_label(node.get("parent"))}`'
                      f' · {"当前分支" if on_mainline else "其他分支"}', ''])
        lines.append(content_markdown(message.get('content', raw_message)))
        shown = set()
        for ref in refs_by_node.get(nid, ()):
            if ref['status'] == 'linked':
                if ref['path'] not in shown:
                    lines.append(f'- 附件 {relative_link(ref["name"] or ref["reference"], path, ref["path"])}')
                    shown.add(ref['path'])
            else:
                reason = '匹配不唯一' if ref['status'] == 'ambiguous' else '缺失'
                lines.append(f'- 附件{reason} `{text_label(ref["reference"] or ref["name"] or ref["field"])}`')
        lines.append('')
    lines.append(APPENDIX + fenced(json_bytes(record).decode(), 'json'))
    return '\n'.join(lines).encode('utf-8', errors='backslashreplace')


def check_archive_note(vault, relative, content_sha):
    note = vault.path(relative).read_text(encoding='utf-8')
    _, appendix = note.rsplit(APPENDIX, 1)
    opening, _, _ = appendix.partition('\n')
    if not re.fullmatch(r'~{3,}json', opening):
        raise ValueError(f'源会话 JSON 代码块无效 {relative}')
    ending = f'\n{opening[:-4]}\n'
    if not appendix.endswith(ending):
        raise ValueError(f'源会话 JSON 代码块未闭合 {relative}')
    raw = appendix[len(opening) + 1:-len(ending)]
    record = load_json(raw)
    if digest(json_bytes(record, canonical=True)) != content_sha:
        raise ValueError(f'归档内容校验失败 {relative}')
    return sum(as_dict(node).get('message') is not None for node in record['mapping'].values())


def newer_than(existing, incoming):
    old = existing.get('update_time')
    new = incoming.get('update_time')
    return isinstance(old, (int, float)) and isinstance(new, (int, float)) and old > new


def current_modified(vault, entry):
    path = vault.path(entry['path'])
    return not path.is_file() or file_digest(path) != entry['note_sha256']


def import_conversation(export, manifest, cid, record, location, run):
    vault = export.vault
    ordered, counts, refs = conversation_data(export, cid, record, location)
    source_sha = digest(json_bytes(record, canonical=True))
    ref_state = [ref for node in sorted(refs) for ref in refs[node]]
    version_id = digest(json_bytes([source_sha, ref_state], canonical=True))
    title = nonempty_string(record.get('title')) or '未命名对话'
    revision = {'content_sha256': source_sha, 'title': title, 'create_time': record.get('create_time'),
                'update_time': record.get('update_time'), 'stats': dict(counts)}
    entry = manifest['conversations'].setdefault(cid, {'current': None, 'versions': {}})
    versions = entry['versions']
    current = versions.get(entry['current'])
    previous = versions.get(version_id)
    locally_changed = current and current_modified(vault, current)

    if locally_changed:
        export.issues['conflicts'].append({'conversation_id': cid, 'location': location,
                                          'reason': '当前笔记已修改或移走', 'local_path': current['path'],
                                          'incoming_sha256': source_sha})
    older = bool(current and newer_than(current, revision))
    if previous:
        if current_modified(vault, previous):
            if not locally_changed or current is not previous:
                export.issues['conflicts'].append({'conversation_id': cid, 'location': location,
                                                  'reason': '已有版本的本地文件已修改或移走',
                                                  'local_path': previous['path'], 'incoming_sha256': source_sha})
            run['unverified_versions'] += 1
            return
        if version_id == entry['current']:
            run['unchanged'] += 1
        elif previous['status'] == 'conflict' and not locally_changed and not older:
            entry['current'] = version_id
            previous['status'] = 'applied'
            run['updated'] += 1
        else:
            if locally_changed:
                export.issues['conflicts'][-1]['incoming_path'] = previous['path']
            run['existing_noncurrent'] += 1
        run['verified_versions'] += 1
        run['verified_messages'] += check_archive_note(vault, previous['path'], source_sha)
        return

    folder = '_迁移/冲突' if locally_changed else '对话'
    token = f'{digest(cid.encode("utf-8", errors="backslashreplace"))[:20]}--{version_id[:20]}'
    filename = f'{clean_name(title)}--{token}.md'
    path = f'{folder}/{filename}'
    note = render_conversation(cid, record, path, ordered, refs, revision)
    occupied = vault.path(path).is_file() and file_digest(vault.path(path)) != digest(note)
    if occupied:
        conflict_path = f'_迁移/冲突/{token}/{filename}'
        export.issues['conflicts'].append({'conversation_id': cid, 'location': location,
                                          'reason': '导入路径已有其他内容', 'local_path': path,
                                          'incoming_path': conflict_path})
        path = conflict_path
        note = render_conversation(cid, record, path, ordered, refs, revision)
    vault.write(path, note)
    revision.update(path=path, note_sha256=digest(note),
                    status='conflict' if locally_changed or occupied else 'applied')
    versions[version_id] = revision
    if locally_changed or occupied:
        if locally_changed:
            for issue in reversed(export.issues['conflicts']):
                if issue['conversation_id'] == cid and issue['reason'] == '当前笔记已修改或移走':
                    issue['incoming_path'] = path
                    break
        run['staged_conflicts'] += 1
    elif older:
        run['older_archived'] += 1
    else:
        entry['current'] = version_id
        run['updated' if current else 'added'] += 1
    run['verified_versions'] += 1
    run['verified_messages'] += check_archive_note(vault, path, source_sha)


def update_index(vault, manifest, export):
    current = [entry['versions'][entry['current']] for entry in manifest['conversations'].values() if entry['current']]
    current.sort(key=lambda x: (clock_time(x['update_time']), x['title'], x['path']), reverse=True)
    lines = ['# ChatGPT 知识库', '', f'## 对话（{len(current)}）', '']
    missing = []
    for item in current:
        if not vault.path(item['path']).is_file():
            missing.append(item['path'])
        lines.append(f'- {link(item["title"], item["path"])} · {clock_time(item["update_time"])[:10]}')
    lines.extend(['', '## Memory', ''])
    memory_links = sorted({entry['path'] or entry['raw_path'] for entry in manifest['memory']})
    for path in memory_links:
        if not vault.path(path).is_file():
            missing.append(path)
        lines.append(f'- {link(PurePosixPath(path).name.split("--", 1)[-1], path)}')
    if not memory_links:
        lines.append('- 待补。可将 `memory-summary.md` 与导出 ZIP 放在同一目录，或通过 `--memory` 指定。')
    data = ('\n'.join(lines) + '\n').encode('utf-8', errors='backslashreplace')
    sha = digest(data)
    dest = vault.path(INDEX)
    existing = file_digest(dest) if dest.is_file() else None
    if existing and existing not in (sha, manifest.get('index_sha256')):
        path = f'_迁移/冲突/首页--{sha[:20]}.md'
        # The candidate is nested, so fix its relative links to point to the same targets.
        candidate = re.sub(r'(?<!\\)\]\((?=[^\n]*\))', '](../../', data.decode('utf-8')).encode('utf-8')
        vault.write(path, candidate)
        export.issues['conflicts'].append({'local_path': INDEX, 'incoming_path': path, 'reason': '首页已手改'})
        return path, len(current), len(memory_links), missing
    vault.write(INDEX, data, replace=True)
    manifest['index_sha256'] = sha
    return INDEX, len(current), len(memory_links), missing


def default_sidecars(zip_path, explicit):
    paths = explicit or [parent / 'memory-summary.md' for parent in
                         (zip_path.parent, Path.cwd(), Path(__file__).resolve().parent)]
    return list(dict.fromkeys(path.resolve() for path in paths if path.is_file()))


def migrate(options):
    zip_path = options.zip.resolve(strict=True)
    for path in options.memory:
        if not path.is_file():
            raise ValueError(f'Memory 文件不存在 {path}')
    before = file_digest(zip_path)
    vault = Vault(options.vault)
    print(f'Vault {vault.root}', flush=True)
    with vault.lock():
        state_path = vault.path(STATE)
        state = {'format': 1, 'conversations': {}, 'memory': [], 'imports': {}}
        if state_path.is_file():
            state = load_json(state_path.read_bytes())
        else:
            vault.write(STATE, dump(state))
        run = Counter()
        with ZipFile(zip_path, 'r') as archive:
            export = Export(archive, vault, before)
            export.collect_assets()
            seen = defaultdict(set)
            for cid, record, location in export.conversations():
                source_sha = digest(json_bytes(record, canonical=True))
                if seen[cid]:
                    export.issues['duplicate_conversation_ids'].append({
                        'conversation_id': cid, 'location': location, 'content_sha256': source_sha,
                        'identical': source_sha in seen[cid]})
                seen[cid].add(source_sha)
                import_conversation(export, state, cid, record, location, run)
            memory = export.import_memory(default_sidecars(zip_path, options.memory))
        after = file_digest(zip_path)
        if before != after:
            raise ValueError('源 ZIP 在运行期间发生变化，未提交索引与会话清单。')
        for entry in memory:
            if entry not in state['memory']:
                state['memory'].append(entry)

        index_path, index_count, index_memories, missing = update_index(vault, state, export)
        for path in missing:
            export.issues['broken_index_links'].append({'path': path})
        audit = f'_迁移/异常/{before}.json'
        catalog = f'_迁移/附件/{before}.json'
        vault.write(catalog, dump({'files': export.asset_paths, 'references': export.references}), replace=True)
        vault.write(audit, dump(dict(export.issues)), replace=True)
        current = [x['versions'][x['current']] for x in state['conversations'].values() if x['current']]
        state['imports'][before] = {'source': zip_path.name, 'shards': export.shards, 'audit': audit,
                                    'attachment_catalog': catalog}
        vault.write(STATE, dump(state), replace=True)

        result = {'vault': str(vault.root), 'source_zip': zip_path.name, 'zip_sha256_before': before,
                  'zip_sha256_after': after, 'shards': export.shards, 'source_records': export.source['records'],
                  'source_conversation_ids': len(seen), 'source_messages': export.source['messages'],
                  'run': dict(run), 'vault_current_conversations': len(current),
                  'vault_current_messages': sum(x['stats'].get('messages', 0) for x in current),
                  'vault_current_nodes': sum(x['stats']['nodes'] for x in current),
                  'vault_current_branchpoints': sum(x['stats']['branchpoints'] for x in current),
                  'vault_conversation_versions': sum(len(x['versions']) for x in state['conversations'].values()),
                  'index': index_path, 'index_conversation_links': index_count, 'index_memory_links': index_memories,
                  'assets_in_zip_copied': len(export.asset_paths), 'attachment_references': len(export.references),
                  'attachment_references_linked': sum(x['status'] == 'linked' for x in export.references),
                  'memory': {'this_run': len(memory), 'vault_items': len(state['memory']),
                             'status': 'imported' if state['memory'] else 'pending'},
                  'issues': {key: len(value) for key, value in export.issues.items()},
                  'anomalies': audit, 'attachment_catalog': catalog, 'manifest': STATE}
        print(dump(result).decode('utf-8'), end='')
    return 2 if (export.issues['missing_shards'] or export.issues['unreadable_json'] or export.issues['unparsed_records']
                 or export.issues['invalid_nodes'] or export.issues['invalid_messages']) else 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('zip', type=Path, help='ChatGPT 导出 ZIP 文件路径')
    parser.add_argument('--vault', type=Path, default=DEFAULT_VAULT, help='独立的 Obsidian Vault 路径')
    parser.add_argument('--memory', type=Path, action='append', default=[], help='另外保存的 Memory 文件，可重复指定')
    options = parser.parse_args()
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding='utf-8')
    try:
        return migrate(options)
    except (ValueError, OSError, BadZipFile, RuntimeError) as error:
        print(f'迁移中止 {error}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
