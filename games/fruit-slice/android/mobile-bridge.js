(() => {
  if (!window.AndroidRecords) return;
  document.documentElement.classList.add('android-app');
  // Dispatch button activation on release; WebView may suppress its synthetic click
  // immediately after a captured canvas swipe. Cancel that click to avoid doubles.
  let buttonTouch=null;
  document.addEventListener('touchstart',e=>{
    const button=e.target.closest?.('button'),t=e.changedTouches[0];
    buttonTouch=e.touches.length===1&&button&&!button.disabled?{button,id:t.identifier,x:t.clientX,y:t.clientY}:null;
  },{passive:true});
  document.addEventListener('touchmove',e=>{if(!buttonTouch)return;const t=[...e.touches].find(t=>t.identifier===buttonTouch.id);if(!t||e.touches.length!==1||Math.hypot(t.clientX-buttonTouch.x,t.clientY-buttonTouch.y)>12)buttonTouch=null;},{passive:true});
  document.addEventListener('touchcancel',()=>{buttonTouch=null;},{passive:true});
  document.addEventListener('touchend',e=>{
    const active=buttonTouch;buttonTouch=null;if(!active||e.touches.length||!active.button.isConnected||active.button.disabled||!e.cancelable)return;
    const t=[...e.changedTouches].find(t=>t.identifier===active.id);if(!t)return;const box=active.button.getBoundingClientRect();
    if(t.clientX<box.left||t.clientX>box.right||t.clientY<box.top||t.clientY>box.bottom)return;
    e.preventDefault();active.button.click();
  },{passive:false});
  if (!Array.prototype.at) Object.defineProperty(Array.prototype,'at',{value:function(i){i=Math.trunc(i)||0;return this[i<0?this.length+i:i];},configurable:true});
  if (!crypto.randomUUID) crypto.randomUUID=()=>{const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const h=[...b].map(v=>v.toString(16).padStart(2,'0')).join('');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;};
  const pending=new Map();let sequence=0;
  const call=(name,...args)=>{try{return JSON.parse(window.AndroidRecords[name](...args));}catch(e){return {ok:false,error:e.message};}};
  window.__suikaExportComplete=(id,result)=>{const done=pending.get(id);if(done){pending.delete(id);done(result);}};
  window.suikaMobile={version:'1.3.0',haptic:()=>window.AndroidRecords.haptic(),records:{
    write:record=>Promise.resolve(call('write',JSON.stringify(record))),
    finish:record=>call('write',JSON.stringify(record)),
    list:()=>Promise.resolve(call('list')),
    export:format=>new Promise(resolve=>{const id='export-'+(++sequence);pending.set(id,resolve);try{window.AndroidRecords.exportRecords(format,id);}catch(e){pending.delete(id);resolve({ok:false,error:e.message});}})
  }};
})();
