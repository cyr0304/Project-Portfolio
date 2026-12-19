import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_POLICY, PolicyStore, normalizePolicy, denialReason, renderConditions } from '../policy.js';
import { activate } from '../index.js';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-conditions-test-'));
  const file = path.join(dir, '中文 条件.json');
  fs.writeFileSync(file, JSON.stringify(DEFAULT_POLICY));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return new PolicyStore(file);
}
const p = changes => normalizePolicy({ ...DEFAULT_POLICY, ...changes });

test('literal braces are retained and disabled policies inject nothing', () => {
  assert.match(renderConditions(p({ rules: '保留 {{token}} 与 <tag> 原文' })), /\{\{token\}\}/);
  assert.equal(renderConditions(p({ rules: '中文', enabled: false })), '');
  assert.equal(renderConditions(p({})), '');
});
test('standard tool denial uses exact names and escaped wildcard patterns', () => {
  const policy = p({ blockedTools: ['write', 'mcp_*', 'a.b'] });
  for (const name of ['write', 'mcp_remote', 'a.b']) assert.ok(denialReason(policy, { name }));
  for (const name of ['rewrite', 'axb', 'read']) assert.equal(denialReason(policy, { name }), undefined);
});
test('read-only denies execution, delegated and unknown tools and allows only known readers', () => {
  const policy = p({ mode: 'readOnly' });
  for (const name of ['write', 'edit', 'bash', 'pwsh', 'run_code', 'run_code_python', 'subagent', 'jobs', 'mcp_read', 'unknown']) assert.ok(denialReason(policy, { name }));
  for (const name of ['read', 'read_image', 'glob', 'grep', 'ask_user', 'session_query']) assert.equal(denialReason(policy, { name }), undefined);
  assert.equal(denialReason(policy, { name: 'str_replace_editor', arguments: { command: 'view' } }), undefined);
  assert.ok(denialReason(policy, { name: 'str_replace_editor', arguments: { command: 'create' } }));
});
test('allow-list defaults closed, deny-list wins and disabled switch bypasses all policy', () => {
  assert.ok(denialReason(p({ mode: 'allowlist' }), { name: 'read' }));
  const policy = p({ mode: 'allowlist', allowedTools: ['*'], blockedTools: ['write'] });
  assert.ok(denialReason(policy, { name: 'write' }));
  assert.equal(denialReason(policy, { name: 'read' }), undefined);
  assert.equal(denialReason(p({ enabled: false, mode: 'readOnly' }), { name: 'write' }), undefined);
});
test('invalid imports are rejected without partial normalization', () => {
  for (const value of [{ schemaVersion: 2 }, { enabled: 'true' }, { revision: -1 }, { rules: 'x'.repeat(24001) }, { blockedTools: ['two words'] }, { allowedTools: ['a'.repeat(161)] }, { mode: 'guess' }]) assert.throws(() => p(value));
  assert.deepEqual(p({ blockedTools: ['read', 'read'] }).blockedTools, ['read']);
});
test('portable file saves atomically, backs up, rejects stale saves, and reads another instance live', t => {
  const store = fixture(t);
  const second = new PolicyStore(store.file);
  const saved = store.save(p({ rules: '不得删除业务记录', mode: 'readOnly' }), 0);
  assert.equal(saved.revision, 1);
  assert.equal(second.read().rules, '不得删除业务记录');
  assert.equal(JSON.parse(fs.readFileSync(store.file + '.bak')).revision, 0);
  assert.throws(() => second.save(p({ rules: '覆盖' }), 0), /其他窗口/);
  assert.equal(second.read().rules, saved.rules);
  assert.equal(fs.existsSync(store.file + '.lock'), false);
});
test('corrupt and missing policies never silently become default policies', t => {
  const store = fixture(t);
  fs.writeFileSync(store.file, '{broken');
  assert.throws(() => store.read());
  fs.unlinkSync(store.file);
  assert.throws(() => store.read());
});
test('host registrations apply to every call and survive corrupt state at startup', async t => {
  const store = fixture(t);
  const routes = [];
  const sections = [], contexts = [], guards = [];
  const ctx = {
    systemPrompt: { section: value => sections.push(value), context: value => contexts.push(value) },
    tools: { guard: fn => guards.push(fn) },
    connection: { fetch: { register: value => routes.push(value) } },
    inject: (_names, callback) => callback(ctx), emit() {}
  };
  fs.writeFileSync(store.file, '{broken');
  activate(ctx, store);
  assert.ok(guards[0]({ name: 'read' }));
  assert.throws(() => sections[0].text());
  fs.writeFileSync(store.file, JSON.stringify(p({ rules: '中文', mode: 'readOnly' })));
  assert.equal(contexts[0].required, true);
  assert.equal(contexts[0].interpolate, false);
  assert.match(sections[0].text(), /中文/);
  assert.ok(guards[0]({ name: 'write', agent: { id: 'old-session' } }));
  assert.ok(guards[0]({ name: 'write', agent: { id: 'new-session' } }));
  assert.ok(guards[0]({ name: 'write', agent: { id: 'child' } }));
  assert.equal(routes.length, 1, 'DSH requires one registration per exact path');
  assert.deepEqual(routes[0].methods, ['GET', 'POST']);
  const get = routes[0].fetch;
  const post = routes[0].fetch;
  const current = await (await get(new Request('http://localhost/api/dsh-global-conditions'))).json();
  assert.equal(current.statistics.denied, 4);
  const missingHeader = await post(new Request('http://localhost/api/dsh-global-conditions', { method: 'POST', body: '{}' }));
  assert.equal(missingHeader.status, 403);
  const request = origin => new Request('http://localhost/api/dsh-global-conditions', { method: 'POST', headers: { 'content-type': 'application/json', 'x-dsh-global-conditions': '1', origin }, body: JSON.stringify({ policy: p({ rules: '已更新' }), expectedRevision: 0 }) });
  assert.equal((await post(request('https://untrusted.example'))).status, 403);
  assert.equal((await post(request('http://localhost'))).status, 200);
  assert.match(sections[0].text(), /已更新/);
  assert.equal((await post(request('http://localhost'))).status, 400);
  const bridged = new Request('http://dsh.internal/api/dsh-global-conditions', { method: 'POST', headers: { host: 'localhost:18249', origin: 'http://localhost:18249', 'content-type': 'application/json', 'x-dsh-global-conditions': '1' }, body: JSON.stringify({ policy: p({ rules: '桥接保存' }), expectedRevision: 1 }) });
  assert.equal((await post(bridged)).status, 200);
});
