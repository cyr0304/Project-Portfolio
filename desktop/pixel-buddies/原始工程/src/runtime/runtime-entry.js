/* Renderer coordinator · Codex Prism · GPL-3.0-only · 2026-12-14 */
let config = initial, disposed = false, dock, effects, mascot, caret, paper, colors, styleEl;
let thumbs = Object.create(null);
const lifetime = new AbortController();
const reducedQuery = win.matchMedia('(prefers-reduced-motion: reduce)');
const listen = (target, event, fn, options = {}) =>
  target?.addEventListener(event, fn, { ...options, signal: lifetime.signal });
const setAttr = (el, name, val) => {
  if (val == null) el.removeAttribute(name);
  else if (el.getAttribute(name) !== String(val)) el.setAttribute(name, String(val));
};
const mode = () => config.themeMode === 'auto' ? (de.dataset.theme === 'light' ? 'light' : 'dark') : config.themeMode;
const palette = () => mode() === 'dark' ? config.darkPalette : config.lightPreset;
const spectrum = () => config.accent !== 'follow' ? config.accent :
  ['warm', 'alabaster'].includes(palette()) ? 'warm' : 'default';
const motion = () => config.enabled && !reducedQuery.matches && de.dataset.reducedMotion !== 'true' ? config.motionLevel : 'off';
const moving = () => ['smooth', 'ultra'].includes(motion());
const text = (zh, en) => (config.language === 'auto' ? de.lang || navigator.language : config.language).startsWith('zh') ? zh : en;
const composerSel = '[data-composer-surface-variant]';
const titlebarSel = 'header[data-app-shell-titlebar="true"]';
// Both the caret and the rim follow sidebar width changes, including 26.1212.
const layoutSel = '[data-app-shell-main-pane],[data-app-shell-left-panel-appearance],[data-app-shell-workspace-row] > aside:has([data-sidebar-navigation-root])';
const editorSel = composerSel + ' :is(.ProseMirror, [contenteditable="true"], textarea)';
const styleVar = (name, value) => de.style.setProperty('--codex-prism-' + name, value);

function sendHost(payload) {
  if (disposed || typeof win.__codexPrismHostCall !== 'function') return false;
  win.__codexPrismHostCall(JSON.stringify(payload));
  return true;
}

// A signed UI can run on the unmodified 0.2.0 daemon. It only understands
// the old, combined winter flag. Keep that flag intact for offline rollback.
// This key contains appearance choices only, never host state or media.
function viewPreferences() {
  const key='codex-prism:view-v1';
  const legacy=!Object.hasOwn(initial.mascot,'winterPets');
  const topKeys=['dotBackground','immersiveTitle','titleStyle'];
  const petKeys=['customTeam','lineup','winter','winterPets','snow'];
  const pick=(obj,keys)=>Object.fromEntries(keys.map(k=>[k,obj[k]]));
  const select=cfg=>({...pick(cfg,topKeys),mascot:pick(cfg.mascot,petKeys)});
  const list=items=>Array.isArray(items) && items.length<=petKinds.length &&
    new Set(items).size===items.length && items.every(k=>petKinds.includes(k));
  function read() {
    try {
      const raw=win.localStorage.getItem(key);
      if(!raw || raw.length>1024)return null;
      const obj=JSON.parse(raw), pet=obj?.mascot;
      if(!pet || !['clear','mist','veil'].includes(obj.titleStyle) ||
        ![obj.dotBackground,obj.immersiveTitle,pet.customTeam,pet.winter,pet.snow].every(v=>typeof v==='boolean') ||
        !list(pet.lineup) || (pet.customTeam && !pet.lineup.length) ||
        !list(pet.winterPets) || (pet.winter && !pet.winterPets.length))return null;
      return select(obj);
    } catch { return null; }
  }
  let saved=read(), host=initial;
  const merge=(cfg,view)=>({...cfg,...view,mascot:{...cfg.mascot,...view.mascot}});
  function receive(next) {
    host=next;
    if(saved){const merged=merge(next,saved);merged.mascot.lineup=next.mascot.lineup;merged.mascot.customTeam=next.mascot.customTeam;return merged;}
    if(!legacy)return next;
    return merge(next,{dotBackground:true,immersiveTitle:true,titleStyle:'veil',
      mascot:{customTeam:false,lineup:[],winterPets:petKinds,snow:next.mascot.winter}});
  }
  function clear() {
    saved=null;
    try { win.localStorage.removeItem(key); } catch {}
  }
  function reset() {
    if(sendHost({type:'resetConfig'}))clear();
    else dock.offline();
  }
  function save(patch) {
    if(!legacy){
      // After installing the full build, carry over the hot UI choices on
      // the first explicit save. No writes during startup or host sync.
      const out=saved ? merge(patch,select(config)) : patch;
      if(!sendHost({type:'patchConfig',patch:out}))return dock.offline();
      if(saved)clear();
      return;
    }
    const out={...patch,mascot:{...patch.mascot}};
    let changed=false;
    for(const [obj,keys] of [[out,topKeys],[out.mascot,petKeys]]){
      for(const k of keys)if(Object.hasOwn(obj,k)){delete obj[k];changed=true;}
    }
    if(!Object.keys(out.mascot).length)delete out.mascot;
    if(changed){
      saved=select(config);
      try {win.localStorage.setItem(key,JSON.stringify(saved));}
      catch {dock.toast(text('本地存储不可用，本次调整仅在当前窗口生效','Storage unavailable. Changes apply to this window only.'));}
    }
    if(Object.keys(out).length && !sendHost({type:'patchConfig',patch:out}))dock.offline();
  }
  listen(win,'storage',event=>{
    if(event.key!==key || disposed)return;
    if(!legacy){
      // A sibling can reset or migrate first. The daemon broadcast and
      // the storage event arrive independently, in either order.
      if(!saved || event.newValue!==null)return;
      saved=null;
      config=host;
    }else{
      saved=read();
      // Do not undo ordinary settings changed since the last host sync.
      config=receive({...config,mascot:{...config.mascot,winter:host.mascot.winter}});
    }
    applyAll();
  });
  return {receive,save,reset};
}
const preferences=viewPreferences();
config=preferences.receive(initial);

function patchConfig(patch, save = true) {
  config = { ...config, ...patch,
    wallpaper: { ...config.wallpaper, ...patch.wallpaper },
    mascot: { ...config.mascot, ...patch.mascot },
  };
  applyAll(save);
  if (save) preferences.save(patch);
}

let openingGuard;
function applyAll(refreshDock = true) {
  if (disposed) return;
  config.hiddenTabs=[];
  config.lightPreset=config.darkPalette='host';
  config.immersiveTitle=config.dotBackground=false;
  const on = config.enabled;
  if(on && config.dynamicOpening){
    if(!openingGuard)openingGuard=mountOpeningGuard();
  }else if(openingGuard){
    openingGuard.destroy();openingGuard=null;
  }
  const attrs = {
    enabled: +on, palette: config.darkPalette, 'light-preset': config.lightPreset,
    theme: mode(), skin: palette(), accent: config.accent, motion: motion(),
    'perf-mode': config.performanceMode ? 'performance' : null,
    'reduce-codex-motion': config.reduceCodexMotion ? '1' : null,
    'dot-background':config.dotBackground?'1':null,
    'title-style':config.immersiveTitle?config.titleStyle:null,
    corners: config.cornerStyle, bubble: config.bubbleStyle, glow: +(config.ambientGlow && config.intensity > 0),
    ligatures: +config.codeLigatures, 'ui-font': +(config.uiFont !== 'default'),
    'code-font': +(config.codeFont !== 'default'),
  };
  for (const [k, v] of Object.entries(attrs)) setAttr(de, 'data-codex-prism-' + k, on || k === 'enabled' ? v : null);
  styleVar('ui-font', config.uiFont);
  styleVar('code-font', config.codeFont);
  styleVar('intensity', config.intensity / 100);
  styleVar('spring', moving() ? springLinear(motion() === 'ultra' ? 'default' : 'snappy').easing : 'ease-out');


  caret.apply();
  effects.apply();
  if (refreshDock) dock.apply();
}

function dispose() {
  if (disposed) return;
  disposed = true;
  openingGuard?.destroy();openingGuard=null;
  lifetime.abort();
  for (const object of [dock, effects, mascot, caret, colors, paper]) {
    try { object?.destroy(); } catch (error) { console.warn('Prism cleanup', error.name); }
  }
  styleEl?.remove();
  // The host may preserve cloned, inactive pages across route transitions.
  for (const el of doc.querySelectorAll('[data-codex-prism-prism-box], [data-codex-prism-prism-mirror], [data-cp-stage-parent]')) {
    for (const attr of ['data-codex-prism-prism-box','data-codex-prism-prism-mirror','data-cp-stage-parent']) el.removeAttribute(attr);
  }
  for (const name of de?.getAttributeNames() || []) if (name.startsWith('data-codex-prism-')) de.removeAttribute(name);
  for (const name of [...(de?.style || [])]) if (name.startsWith('--codex-prism-')) de.style.removeProperty(name);
  for (const key of ['Version', 'Instance', 'StateRevision', 'Dispose', 'ApplyHostState', 'IncomingMedia', 'MediaError', 'UpdateState']) {
    delete win['__codexPrism' + key];
  }
}

function boot() {
  de = doc.documentElement;
  if (disposed || excluded() || !doc.getElementById('root')) return dispose();
  try {
    styleEl = doc.createElement('style');
    styleEl.id = 'codex-prism-styles';
    styleEl.textContent = STYLE_CSS;
    doc.head.append(styleEl);


    caret = mountSmoothCaret();
    mascot = mountMascotCompanion();
    effects = mountConversation();
    dock = mountPrismDock();
    const hostChanges = new MutationObserver(() => excluded() ? dispose() : applyAll());
    hostChanges.observe(de, { attributes: true, attributeFilter: ['data-theme', 'lang', 'data-codex-window-type', 'data-reduced-motion'] });
    const styleChanges = new MutationObserver(() => {
      if (!disposed && !styleEl.isConnected) doc.head.append(styleEl);
    });
    styleChanges.observe(doc.head, { childList: true });
    lifetime.signal.addEventListener('abort', () => { hostChanges.disconnect(); styleChanges.disconnect(); });
    listen(reducedQuery, 'change', applyAll);
    win.__codexPrismApplyHostState = (next, includesMedia) => {
      if (disposed || !next) return false;
      const { _revision, _thumbs, ...settings } = next;
      if (_thumbs) thumbs = _thumbs;
      config = preferences.receive(settings);
      win.__codexPrismStateRevision = String(_revision || '');
      applyAll();
      return true;
    };
    applyAll();
    win.__codexPrismInstance = instance;
    win.__codexPrismVersion = VERSION;
    sendHost({ type: 'requestSync' });
  } catch (error) {
    dispose();
    throw error;
  }
}
win.__codexPrismDispose = dispose;
if (doc.readyState === 'loading') listen(doc, 'DOMContentLoaded', boot, { once: true });
else boot();

/* Only adjust verified pairs of native opening animations in this renderer. */
function mountOpeningGuard(){
  const token=':has(> [data-chatgpt-agent-turn-start]) ~ * > *';
  const entries=new Map(), groups=new Map(), seen=new WeakSet();
  let stopped=false;
  function scan(sheet){
    if(!sheet || seen.has(sheet) || !sheet.href?.startsWith('app://-/'))return;
    const candidates=new Map();
    function walk(parent){
      for(const rule of parent.cssRules){
        const t=rule.selectorText;
        if(t?.includes(token) && rule.style?.cssText===("animation: "+rule.style.animation+";") && rule.style.animation){
          const nested=t.startsWith('& ');
          const container=nested?parent.selectorText:t.split(' ')[0];
          const name=/^\.(opening-[a-zA-Z0-9_-]+)(?:$|:)/.exec(container||'')?.[1];
          const prefix=nested?'&':'.'+name;
          const short=prefix+' .turn-action-controls';
          const expected='.'+name+(nested?':has([data-d-streaming-reveal], [data-response-widget-pending])':'');
          const animation=nested?/^5s ease 0s 1 normal none running waitForOpening-[a-zA-Z0-9_-]+$/.test(rule.style.animation):
            rule.style.animation==='var(--motion-fade-in) .32s var(--ease-basic)';
          if(name && animation && container===expected && t===prefix+' '+token+', '+short){
            if(!candidates.has(name))candidates.set(name,[]);
            candidates.get(name).push({rule,t,short,nested});
          }
        }
        if(rule.cssRules?.length)walk(rule);
      }
    }
    try{walk(sheet);seen.add(sheet)}catch{return}
    for(const [name,pair] of candidates){
      if(pair.length!==2 || pair[0].nested===pair[1].nested)continue;
      if(!groups.has(name))groups.set(name,doc.getElementsByClassName(name));
      for(const item of pair)entries.set(item.rule,{...item,name});
    }
  }
  function restore(item){
    try{if(item.rule.selectorText===item.short)item.rule.selectorText=item.t}catch{}
  }
  function sync(){
    if(stopped)return;
    try{
      for(const [rule,item] of entries){
        if(rule.parentStyleSheet?.ownerNode?.isConnected===false){
          restore(item);entries.delete(rule);continue;
        }
        const current=rule.selectorText;
        if(current!==item.t && current!==item.short){destroy();return}
        const next=groups.get(item.name).length?item.t:item.short;
        if(current!==next)rule.selectorText=next;
      }
    }catch{destroy()}
  }
  function loaded(e){
    if(e.target?.tagName==='LINK'){scan(e.target.sheet);sync()}
  }
  const observer=new MutationObserver(sync);
  function destroy(){
    stopped=true;observer.disconnect();doc.removeEventListener('load',loaded,true);
    entries.forEach(restore);entries.clear();groups.clear();
  }
  for(const sheet of doc.styleSheets)scan(sheet);
  observer.observe(doc.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['class']});
  doc.addEventListener('load',loaded,true);
  sync();
  return {destroy};
}

