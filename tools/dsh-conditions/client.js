window.__ModuleLoader__.load({
  id: 'dsh-global-conditions',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef } = React;
    const API = 'api/dsh-global-conditions';
    const css = `
      .dgc{--dgc-bg:var(--dsw-alias-bg-base,#fff);--dgc-card:var(--dsw-alias-bg-container,#f8f9fa);--dgc-text:var(--dsw-alias-text-primary,#20252b);--dgc-sub:var(--dsw-alias-text-secondary,#626a75);--dgc-line:var(--dsw-alias-border-primary,#dfe3e7);color:var(--dgc-text);font:inherit;line-height:1.65;box-sizing:border-box;min-width:0}
      .dgc *{box-sizing:border-box}.dgc-page{padding:24px;max-width:960px;margin:auto}.dgc-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:20px}.dgc h2{font-size:22px;line-height:1.4;margin:0 0 6px;font-weight:650}.dgc p{margin:4px 0}.dgc-sub{color:var(--dgc-sub);font-size:12px}.dgc-badge{border:1px solid var(--dgc-line);padding:4px 10px;border-radius:30px;white-space:nowrap;font-size:12px}.dgc-card{border:1px solid var(--dgc-line);background:var(--dgc-card);border-radius:12px;padding:18px;margin:12px 0}.dgc-row{display:flex;align-items:center;justify-content:space-between;gap:14px}.dgc-label{display:block;font-size:14px;font-weight:600;margin:0 0 8px}.dgc-note{color:var(--dgc-sub);font-size:12px;white-space:pre-wrap}.dgc textarea,.dgc select{font:inherit;color:var(--dgc-text);background:var(--dgc-bg);border:1px solid var(--dgc-line);border-radius:8px;padding:10px 12px;width:100%}.dgc textarea{resize:vertical;min-height:200px;line-height:1.75}.dgc textarea.dgc-small{min-height:76px;font-family:ui-monospace,monospace;font-size:12px}.dgc select{margin-bottom:8px}.dgc textarea:focus,.dgc select:focus{outline:2px solid var(--dsw-alias-brand-primary,#167d71);outline-offset:2px}.dgc-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-top:16px}.dgc button{font:inherit;cursor:pointer;border:1px solid var(--dgc-line);color:var(--dgc-text);background:var(--dgc-bg);border-radius:8px;padding:7px 13px;font-size:13px}.dgc button:disabled{opacity:.5;cursor:default}.dgc button.dgc-primary{background:var(--dsw-alias-brand-primary,#167d71);color:var(--dsw-alias-text-on-brand,#fff);border-color:transparent;font-weight:600}.dgc button.dgc-switch{width:44px;min-width:44px;height:26px;border-radius:20px;padding:3px;display:flex;align-items:center;background:var(--dgc-line)}.dgc button.dgc-switch[aria-checked=true]{background:var(--dsw-alias-brand-primary,#167d71);justify-content:flex-end}.dgc-switch span{display:block;width:18px;height:18px;background:#fff;border-radius:50%}.dgc-count{text-align:right;font-size:11px;color:var(--dgc-sub)}.dgc-status{padding:10px 12px;border-left:3px solid var(--dsw-alias-brand-primary,#167d71);background:var(--dgc-card);margin:12px 0;font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere}.dgc-error{border-left-color:var(--dsw-alias-error-primary,#c53c3c)}.dgc details{font-size:12px;margin-top:12px}.dgc summary{cursor:pointer;color:var(--dgc-sub)}.dgc li{margin:6px 0;overflow-wrap:anywhere}.dgc-dock{width:100%;padding:4px 0}.dgc-dock-head{display:flex;align-items:center;gap:8px}.dgc-dock-head button{font-size:12px;padding:4px 10px}.dgc-inline{max-height:65vh;overflow:auto;overscroll-behavior:contain;margin-top:8px;border:1px solid var(--dgc-line);border-radius:12px;background:var(--dgc-bg)}.dgc-inline .dgc-page{padding:18px}.dgc-inline h2{font-size:18px}.dgc-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}.dgc-stat{font-variant-numeric:tabular-nums}.dgc label{cursor:default}@media(max-width:600px){.dgc-page{padding:14px}.dgc-head{flex-wrap:wrap}.dgc-grid{grid-template-columns:1fr}.dgc-card{padding:14px}}@media(prefers-color-scheme:dark){.dgc{--dgc-bg:var(--dsw-alias-bg-base,#1c1f24);--dgc-card:var(--dsw-alias-bg-container,#24282e);--dgc-text:var(--dsw-alias-text-primary,#e5e8ec);--dgc-sub:var(--dsw-alias-text-secondary,#a4adb9);--dgc-line:var(--dsw-alias-border-primary,#3a414b)}}
      .dgc{--dgc-card:var(--dsw-alias-bg-layer-2,var(--dgc-bg));--dgc-text:var(--dsw-alias-label-primary,#20252b);--dgc-sub:var(--dsw-alias-label-secondary,#626a75);--dgc-line:var(--dsw-alias-border-l1,#dfe3e7)}
      .dgc button.dgc-primary,.dgc button.dgc-switch[aria-checked=true]{background:var(--dsw-alias-state-business-primary,#167d71)}
      .dgc-error{border-left-color:var(--dsw-alias-state-error-primary,#c53c3c)}
    `;
    const listText = items => items.join('\n');
    const parseList = text => [...new Set(text.split(/[\s,，;；]+/).map(x => x.trim()).filter(Boolean))];
    const signature = p => JSON.stringify([p.enabled, p.rules, p.mode, p.blockedTools, p.allowedTools]);
    async function request(init = {}) {
      const response = await fetch(new URL(API, document.baseURI), { credentials: 'same-origin', cache: 'no-store', ...init });
      const text = await response.text();
      let value;
      try { value = JSON.parse(text); }
      catch { throw new Error(response.status === 404 ? '宿主接口未启用。请重启 DSH，并确认插件条目已启用。' : `宿主返回无效数据 (${response.status})。请检查 DSH 的插件状态。`); }
      if (!response.ok || !value.ok) throw new Error(value.error || `请求失败 (${response.status})`);
      return value;
    }
    function download(value) {
      const blob = new Blob([JSON.stringify(value, null, 2) + '\n'], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = 'dsh-global-conditions.json'; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    function Editor() {
      const [saved, setSaved] = useState(null);
      const [draft, setDraft] = useState(null);
      const [blocked, setBlocked] = useState('');
      const [allowed, setAllowed] = useState('');
      const [meta, setMeta] = useState(null);
      const [busy, setBusy] = useState(false);
      const [notice, setNotice] = useState('');
      const [error, setError] = useState('');
      const fileRef = useRef(null);
      const active = useRef(true);
      const accept = data => {
        setSaved(data.policy); setDraft(data.policy); setBlocked(listText(data.policy.blockedTools)); setAllowed(listText(data.policy.allowedTools)); setMeta(data);
      };
      const assembled = draft && { ...draft, blockedTools: parseList(blocked), allowedTools: parseList(allowed) };
      const dirty = !!(saved && assembled && signature(saved) !== signature(assembled));
      async function load() {
        setBusy(true); setError('');
        try { const data = await request(); if (active.current) { accept(data); setNotice('已读取当前生效条件。'); } }
        catch (e) { if (active.current) setError(e.message); }
        finally { if (active.current) setBusy(false); }
      }
      useEffect(() => { active.current = true; void load(); return () => { active.current = false; }; }, []);
      const update = (key, value) => { setDraft(prev => ({ ...prev, [key]: value })); setNotice('草稿尚未生效，点击“保存并生效”后应用。'); };
      async function save() {
        setBusy(true); setError('');
        try {
          const result = await request({ method: 'POST', headers: { 'content-type': 'application/json', 'x-dsh-global-conditions': '1' }, body: JSON.stringify({ policy: assembled, expectedRevision: saved.revision }) });
          if (!active.current) return;
          accept({ ...meta, ...result });
          setNotice(`修订 ${result.policy.revision} 已保存。从下一个模型请求及尚未通过守卫的工具调用开始生效；已发出的请求与已开始的工具不会被撤回。`);
        } catch (e) { if (active.current) setError(e.message); }
        finally { if (active.current) setBusy(false); }
      }
      async function importFile(event) {
        const file = event.target.files?.[0]; event.target.value = '';
        if (!file) return;
        try {
          if (file.size > 160000) throw new Error('条件文件过大。');
          const value = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
          if (value.schemaVersion !== 1 || typeof value.rules !== 'string' || value.rules.length > 24000 || typeof value.enabled !== 'boolean' || !['standard', 'readOnly', 'allowlist'].includes(value.mode) || !Array.isArray(value.blockedTools) || !Array.isArray(value.allowedTools) || [...value.blockedTools, ...value.allowedTools].some(x => typeof x !== 'string')) throw new Error('文件格式无效，请选择本插件导出的 JSON。');
          if (!active.current) return;
          setDraft({ ...value, revision: saved.revision, updatedAt: saved.updatedAt }); setBlocked(listText(value.blockedTools)); setAllowed(listText(value.allowedTools)); setError(''); setNotice('已导入草稿；点击“保存并生效”应用到这台机器。');
        } catch (e) { if (active.current) setError(e.message); }
      }
      const field = (title, content, note) => h('div', { className: 'dgc-card' }, h('div', { className: 'dgc-label' }, title), content, note && h('div', { className: 'dgc-note' }, note));
      return h('section', { className: 'dgc dgc-page', 'aria-label': '全局条件编辑器' },
        h('style', null, css),
        h('div', { className: 'dgc-head' }, h('div', null, h('h2', null, '全局条件'), h('p', { className: 'dgc-sub' }, '一次设置，持续作用于当前配置中的每个会话。')), saved && h('span', { className: 'dgc-badge' }, saved.enabled ? '已启用 · r' + saved.revision : '已暂停 · r' + saved.revision)),
        error && h('div', { className: 'dgc-status dgc-error', role: 'alert' }, error),
        !draft ? h('div', null, h('p', null, busy ? '正在读取条件…' : '条件读取失败。请确认宿主插件已启用，并检查 data/policy.json。'), h('button', { onClick: load, disabled: busy }, '重新读取')) : h(React.Fragment, null,
          h('div', { className: 'dgc-card dgc-row' }, h('div', null, h('strong', null, '启用全局条件'), h('p', { className: 'dgc-sub' }, '新会话、继续的历史会话和同宿主子代理均适用。')), h('button', { type: 'button', className: 'dgc-switch', role: 'switch', 'aria-label': '启用全局条件', 'aria-checked': draft.enabled, onClick: () => update('enabled', !draft.enabled), disabled: busy }, h('span'))),
          field('你希望 DSH 始终遵守的条件', h(React.Fragment, null,
            h('textarea', { 'aria-label': '全局文字条件', value: draft.rules, maxLength: 24000, placeholder: '在这里输入条件，每行一条。例如：\n1. 修改已有文件前先保留可恢复的备份。\n2. 不得擅自删除业务数据。\n3. 回复使用简体中文；完成后说明改动与验证结果。', onChange: e => update('rules', e.target.value), disabled: busy }),
            h('div', { className: 'dgc-count' }, draft.rules.length + ' / 24000')
          ), '保存后在每一步请求前重新注入；无需逐个会话粘贴。空白条件配合标准模式不会新增限制。'),
          field('工具执行规则', h(React.Fragment, null,
            h('select', { 'aria-label': '工具执行模式', value: draft.mode, onChange: e => update('mode', e.target.value), disabled: busy },
              h('option', { value: 'standard' }, '标准模式：文字条件 + 禁用清单'),
              h('option', { value: 'readOnly' }, '只读锁：仅允许内置读取和检索工具'),
              h('option', { value: 'allowlist' }, '白名单模式：仅允许列出的工具')
            ),
            h('div', { className: 'dgc-note' }, draft.mode === 'readOnly' ? '只读锁会阻止写文件、命令行、代码执行、MCP、委派及未知工具；不会解析命令是否“看起来只读”。' : draft.mode === 'allowlist' ? '空白名单会阻止全部工具。允许命令行或代码执行后，它们拥有的写入能力也会放行。' : '文字条件由模型理解；禁用清单由宿主在工具执行前检查。'),
            h('div', { className: 'dgc-grid', style: { marginTop: 14 } },
              h('label', null, h('span', { className: 'dgc-label' }, '禁用工具（优先于白名单）'), h('textarea', { className: 'dgc-small', 'aria-label': '禁用工具', value: blocked, placeholder: 'write\nedit\nmcp_*', onChange: e => { setBlocked(e.target.value); setNotice('草稿尚未生效。'); }, disabled: busy })),
              draft.mode === 'allowlist' && h('label', null, h('span', { className: 'dgc-label' }, '允许工具'), h('textarea', { className: 'dgc-small', 'aria-label': '允许工具', value: allowed, placeholder: 'read\ngrep\nglob', onChange: e => { setAllowed(e.target.value); setNotice('草稿尚未生效。'); }, disabled: busy }))
            ), h('div', { className: 'dgc-note' }, '每行一个工具名，也可用空格、逗号分隔。支持 * 通配符；按实际工具名称匹配。')
          )),
          h('div', { className: 'dgc-actions' },
            h('button', { className: 'dgc-primary', onClick: save, disabled: busy || !dirty }, busy ? '处理中…' : '保存并生效'),
            h('button', { onClick: () => { if (!dirty || window.confirm('重新加载会丢弃尚未保存的草稿，是否继续？')) void load(); }, disabled: busy }, '重新加载'),
            h('button', { onClick: () => download(assembled), disabled: busy }, dirty ? '导出草稿' : '导出条件'),
            h('button', { onClick: () => { if (!dirty || window.confirm('导入会替换尚未保存的草稿，是否继续？')) fileRef.current?.click(); }, disabled: busy }, '导入条件'),
            h('input', { ref: fileRef, type: 'file', accept: '.json,application/json', style: { display: 'none' }, onChange: importFile, 'aria-label': '导入条件文件' }),
            h('span', { className: 'dgc-sub' }, dirty ? '有未保存的修改' : '与已保存条件一致')
          ),
          notice && h('div', { className: 'dgc-status', role: 'status' }, notice),
          h('div', { className: 'dgc-card' }, h('strong', null, '生效范围与边界'), h('p', { className: 'dgc-note' }, '覆盖安装本插件的当前 DSH 配置（profile）。其他配置及其他机器需要分别安装。已完成的历史消息不会重写，已运行的操作不会回滚。'), h('p', { className: 'dgc-note' }, '文字条件无法保证模型零违例；只读锁和工具清单可在 DSH 工具入口强制拦截。第三方插件自行运行的后台程序、外部代理和人工操作不受本守卫控制。')),
          h('details', null, h('summary', null, '状态与最近拦截'),
            h('p', { className: 'dgc-note dgc-stat' }, `已保存指纹 ${meta?.fingerprint || '—'} · 本次宿主运行拦截 ${meta?.statistics?.denied || 0} 次`),
            h('p', { className: 'dgc-note' }, '只读工具：' + (meta?.readOnlyTools || []).join('、') + '；另允许 str_replace_editor 的 view 操作。'),
            h('p', { className: 'dgc-note' }, '状态在打开面板或重新加载时更新。日志只保留本次运行最近 30 次拦截的时间、工具名及原因。'),
            h('ul', null, ...(meta?.statistics?.recent || []).map((item, i) => h('li', { key: i }, item.time + ' · ' + item.tool + '\n' + item.reason)))
          )
        )
      );
    }
    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id: 'dsh-global-conditions', order: 45, label: () => '全局条件' }, Editor));
      }
    };
  }
});
