import crypto from 'node:crypto';

// Wire format checked against Tencent/openclaw-weixin, docs/protocol.md.
export const API_BASE = 'https://ilinkai.weixin.qq.com';
export const CHANNEL_VERSION = '2.4.10';
export function trustedApiBase(value = API_BASE) {
  const url = new URL(value.includes('://') ? value : `https://${value}`);
  if (url.protocol !== 'https:' || !(url.hostname === 'weixin.qq.com' || url.hostname.endsWith('.weixin.qq.com')) || url.port || url.username || url.password) {
    throw new Error('拒绝非微信官方 API 地址');
  }
  return url.origin;
}
export async function apiRequest(base, endpoint, { token, body, timeout = 40000, signal, fetchImpl = fetch } = {}) {
  const headers = { 'iLink-App-Id': 'bot', 'iLink-App-ClientVersion': String((2 << 16) | (4 << 8) | 10) };
  const options = { headers, redirect: 'error', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout) };
  if (body !== undefined) {
    options.method = 'POST';
    Object.assign(headers, { 'Content-Type': 'application/json', AuthorizationType: 'ilink_bot_token', 'X-WECHAT-UIN': Buffer.from(String(crypto.randomBytes(4).readUInt32BE())).toString('base64') });
    if (token) headers.Authorization = `Bearer ${token.trim()}`;
    options.body = JSON.stringify(token ? { ...body, base_info: { channel_version: CHANNEL_VERSION, bot_agent: 'CodexWeChatBridge/1.0.0' } } : body);
  }
  const response = await fetchImpl(new URL(endpoint, `${trustedApiBase(base)}/`), options);
  if (!response.ok) throw new Error(`微信 HTTP ${response.status}`);
  const text = await response.text();
  // Preserve uint64 IDs before JSON.parse rounds them; other numeric fields stay numeric.
  const data = JSON.parse(text.replace(/("message_id"\s*:\s*)(\d{15,})(?=\s*[,}])/g, '$1"$2"'));
  if ((data.ret !== undefined && data.ret !== 0) || (data.errcode !== undefined && data.errcode !== 0)) {
    const error = new Error(`微信 API 错误 ${data.errcode || data.ret}`);
    error.code = data.errcode || data.ret;
    throw error;
  }
  return data;
}
export function messageKey(msg) {
  return String(msg.message_id || msg.client_id || crypto.createHash('sha256').update(JSON.stringify(msg)).digest('hex'));
}
export function messageText(msg) {
  return (msg.item_list || []).map(item => item.text_item?.text || item.voice_item?.text || '').filter(Boolean).join('\n');
}
export function isOwnerMessage(msg, account) {
  return Boolean(account?.userId && msg.from_user_id === account.userId && msg.message_type === 1 && !msg.group_id);
}
export function textChunks(text, limit = 1800) {
  const characters = Array.from(text || 'Codex 未返回文字。');
  const result = [];
  for (let i = 0; i < characters.length; i += limit) result.push(characters.slice(i, i + limit).join(''));
  return result;
}
export function sendBody(to, contextToken, text, clientId) {
  return { msg: { from_user_id: '', to_user_id: to, client_id: clientId, message_type: 2, message_state: 2, context_token: contextToken, item_list: [{ type: 1, text_item: { text } }] } };
}
