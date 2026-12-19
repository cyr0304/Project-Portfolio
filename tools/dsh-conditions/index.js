import { fileURLToPath } from 'node:url';
import { PolicyStore, fingerprint, renderConditions, denialReason, READ_ONLY_TOOLS, MAX_FILE_BYTES } from './policy.js';

export const name = 'dsh-global-conditions';
export const inject = ['systemPrompt', 'tools'];
const API = '/api/dsh-global-conditions';
const DEFAULT_FILE = fileURLToPath(new URL('./data/policy.json', import.meta.url));
const json = (value, status = 200) => Response.json(value, { status, headers: { 'cache-control': 'no-store' } });

export function activate(ctx, store) {
  if (typeof ctx.systemPrompt?.section !== 'function' || typeof ctx.systemPrompt?.context !== 'function' || typeof ctx.tools?.guard !== 'function') throw new Error('全局条件需要 DSH 0.2.1-rc.3 的 systemPrompt.context 和 tools.guard 接口；插件未启用。');
  // Keep the guard installed even if the data file is missing/corrupt at boot.
  // Prompt assembly then fails and every attempted tool call is denied.
  const statistics = { denied: 0, recent: [] };
  const recordDenial = (exec, reason) => {
    statistics.denied++;
    statistics.recent.unshift({ time: new Date().toISOString(), tool: String(exec?.name || ''), reason });
    statistics.recent.length = Math.min(30, statistics.recent.length);
  };
  ctx.systemPrompt.section({
    name: 'dsh-global-conditions:policy', order: 20000, interpolate: false,
    text: () => renderConditions(store.read())
  });
  // Required contexts also survive presets with a complete custom system prompt
  // or suppression of optional runtime context. DSH persists these snapshots.
  ctx.systemPrompt.context({
    name: 'dsh-global-conditions:required', order: 30000, required: true, interpolate: false,
    text: () => renderConditions(store.read())
  });
  ctx.tools.guard(exec => {
    let reason;
    try { reason = denialReason(store.read(), exec); }
    catch { reason = '[全局条件] 无法读取有效条件文件，工具已锁定。请检查插件 data/policy.json 或恢复其 .bak 备份。'; }
    if (reason !== undefined) recordDenial(exec, reason);
    return reason;
  });
  ctx.inject(['connection'], child => {
    const safe = fn => async request => {
      try { return await fn(request); }
      catch (error) { return json({ ok: false, error: error.message || String(error) }, 400); }
    };
    child.connection.fetch.register({
      path: API, methods: ['GET', 'POST'], requestBody: 'buffered',
      fetch: safe(async request => {
        if (request.method === 'GET') {
        const policy = store.read();
        return json({ ok: true, policy, fingerprint: fingerprint(policy), readOnlyTools: READ_ONLY_TOOLS, statistics, capabilities: { prompt: true, requiredContext: true, toolGuard: true } });
        }
        if (request.method !== 'POST') return json({ ok: false, error: '不支持的请求方法。' }, 405);
        if (request.headers.get('x-dsh-global-conditions') !== '1' || !request.headers.get('content-type')?.startsWith('application/json')) return json({ ok: false, error: '保存必须由条件面板提交 JSON。' }, 403);
        const origin = request.headers.get('origin');
        // Connection's HTTP bridge uses an internal URL; the real authority is
        // in Host. Connection itself applies authentication and its Origin fence.
        const authority = request.headers.get('host') || new URL(request.url).host;
        if (origin && new URL(origin).host !== authority) return json({ ok: false, error: '已拒绝跨来源保存。' }, 403);
        const text = await request.text();
        if (Buffer.byteLength(text, 'utf8') > MAX_FILE_BYTES) return json({ ok: false, error: '提交内容过大。' }, 413);
        const body = JSON.parse(text);
        const policy = store.save(body.policy, body.expectedRevision);
        ctx.emit('system-prompt/change');
        return json({ ok: true, policy, fingerprint: fingerprint(policy) });
      })
    });
  });
  return { store, statistics };
}

export function apply(ctx) { activate(ctx, new PolicyStore(DEFAULT_FILE)); }
