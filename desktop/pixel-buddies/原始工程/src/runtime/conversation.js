/* Prism Lite · GPL-3.0-only */
function mountConversation() {
  let composer,pane,tail,timer=0,rescanId=0,typingUntil=0,lastScan=0,dirty=true,sleeping=false,streaming=false;
  const paused=()=>sleeping||performance.now()<typingUntil;
  const controls=mountComposerControls(()=>{});
  const readingClock=mountReadingClock(v=>mascot.rest(v&&config.onDemand));
  const host = doc.getElementById('root');
  const feedback=mountTaskFeedback();
  const tasks = mountTaskSignals(scheduleScan);
  const liveBlock = '[data-live-response-surface] :is(p,li,pre,h1,h2,h3), [data-response-update-host]';
  const watchFor = composerSel + ', ' + titlebarSel + ', [data-user-message-bubble], [data-app-shell-main-surface], [data-live-response-surface], ' + taskMarkers;
  const active = new Set();
  // A ResizeObserver is delivered after layout. Do not re-scan the thread
  // for every line of typing or every adjustment to the composer height.
  const resize = new ResizeObserver(()=>{if(composer && !composer.offsetWidth)switchScan()});
  
  function animate(el, frames, opts) {
    if (!moving() || config.reduceCodexMotion || paused() || !el?.animate) return;
    const anim = el.animate(frames, opts);
    active.add(anim);
    anim.onfinish = anim.oncancel = () => active.delete(anim);
  }
  function scan() {
    rescanId = 0;lastScan=performance.now();
    if (disposed || sleeping) return;
    const focused=doc.activeElement?.closest?.(composerSel);
    const current=composer?.isConnected && !inactiveSurface(composer) && composer.offsetWidth>90 ? composer : null;
    const candidates = config.enabled ? (focused && !inactiveSurface(focused) && focused.offsetWidth>90 ? [focused] : current && !dirty ? [current] : host.querySelectorAll(composerSel)) : [];
    const visible = Array.from(candidates).filter(el => {
      if (el.closest('[role="dialog"]') || inactiveSurface(el)) return false;
      const r = el.getBoundingClientRect();
      return r.width > 90 && r.height > 10 && r.top < innerHeight && r.bottom > 0 && el.querySelector('.ProseMirror,[contenteditable="true"],textarea');
    });
    const next = visible.find(el => el.contains(doc.activeElement)) || visible.at(-1);
    const main = next?.closest('[data-app-shell-main-surface],main') || next?.closest('[data-app-shell-main-pane]');
    const changed=next!==composer || main!==pane;
    if(changed){resize.disconnect();composer=next;pane=main;if(next)resize.observe(next);tail=null;}
    if(dirty || !tail?.isConnected || !pane?.contains(tail))tail=null;
    dirty=false;
    const task=tasks.read(composer,pane,scope=>{
      if(tail && scope.contains(tail))return tail;
      const turns=scope.querySelectorAll('[data-turn-transcript]');
      for(let i=turns.length-1;i>=0;i--)if(!inactiveSurface(turns[i]))return tail=turns[i];
    });
    if(streaming!==task.busy)readingClock.touch();
    streaming=task.busy;
    feedback.apply(composer,pane,task);
    if(changed) controls.apply(composer);
  }
  function scheduleScan(){
    if(disposed || sleeping || rescanId || timer)return;
    const delay=Math.max(0, Math.min(600,typingUntil-performance.now()),lastScan+110-performance.now());
    if(delay>0){timer=setTimeout(()=>{timer=0;if(!disposed&&!sleeping)rescanId=requestAnimationFrame(scan)},delay);return;}
    rescanId=requestAnimationFrame(scan);
  }
  function switchScan(){
    dirty=true;typingUntil=0;lastScan=-Infinity;
    clearTimeout(timer);timer=0;
    if(rescanId)cancelAnimationFrame(rescanId);
    // Coalesce React commits and bind decorations after the first host paint.
    rescanId=requestAnimationFrame(()=>{
      rescanId=0;
      if(!sleeping&&!disposed)rescanId=requestAnimationFrame(scan);
    });
  }
  const observer = new MutationObserver(changes => {
    if (disposed || !config.enabled || sleeping) return;
    if((composer && !composer.isConnected) || changes.length>60 || changes.some(c=>c.attributeName==='data-app-shell-active-page')){
      switchScan();dock?.schedulePosition();return;
    }
    let count = 0;
    for (const change of changes) {
      if(change.target.closest?.('[data-app-shell-active-page=false],.ProseMirror,[contenteditable="true"],.cp-dual-stage,.cp-smooth-caret'))continue;
      if (change.type === 'attributes') {
        if(change.attributeName==='data-app-shell-active-page'){
          dirty=true;
          dock?.schedulePosition();
        }
        if (change.attributeName !== 'aria-label' || (streaming && change.target.closest('[data-turn-summary-slot],[data-turn-disclosure-button]')) || (composer?.contains(change.target) &&
            (change.target.matches(stopControl) || (streaming && change.target.matches('button'))))) scheduleScan();
        continue;
      }
      if(config.longChat && pane && change.removedNodes.length && !change.target.closest?.('[data-turn-transcript],'+composerSel)) {
        for(const node of change.removedNodes) if(node.nodeType===1 &&
            (node.hasAttribute('data-turn-transcript') || node.querySelector('[data-turn-transcript]'))) {
          dirty=true;scheduleScan();break;
        }
      }
      if(streaming && (change.target.closest?.('[data-activity-text-slot]') ||
        (change.removedNodes.length && [...change.removedNodes].some(n=>n.nodeType===1 && n.matches(taskDetails)))))scheduleScan();
      if (composer && (!composer.isConnected || (composer.contains(change.target) &&
          [...change.removedNodes].some(node=>node.nodeType===1 && (node.matches(stopControl) || node.querySelector(stopControl)))))) scheduleScan();
      for (const el of change.addedNodes) {
        if (el.nodeType !== 1 || el.matches('canvas,.cp-smooth-caret,.cp-atmosphere,#codex-prism-mascot-host') || el.closest('#codex-prism-mascot-host')) continue;
        if(el.matches('[data-app-shell-main-surface],[data-app-shell-active-page],'+composerSel)){
          switchScan();return;
        }
        if (el.matches(watchFor) || (el.childElementCount && el.querySelector(watchFor))) {
          if (el.matches(titlebarSel) || el.querySelector(titlebarSel)) dock?.schedulePosition();
          if(config.longChat && (el.hasAttribute('data-turn-transcript') || el.querySelector('[data-turn-transcript]')))dirty=true;
          if(el.matches('[data-user-message-bubble]') || el.querySelector('[data-user-message-bubble]')) dirty=true;
          scheduleScan();
        }
        if (moving() && !config.reduceCodexMotion && !paused() && streaming && count < 4 && el.matches(liveBlock) && pane?.contains(el) && !el.closest('[data-app-shell-active-page="false"]')) {
          animate(el,[{opacity:.35,translate:'0 3px'},{opacity:1,translate:'0 0'}],
            { duration:motion()==='ultra'?300:190, delay:count++ * 22, easing:'cubic-bezier(.22,1,.36,1)' });

        }
      }
    }
  });
  const observe=()=>observer.observe(host, {childList:true,subtree:true,attributes:true,
    attributeFilter:['data-app-shell-active-page','aria-label','data-composer-placement','data-stop-response','data-turn-status',
      'data-final-response','data-turn-error','data-response-error','data-tool-kind','data-test-status','data-changed-file-count',
      'data-approval-pending','data-approval-request','data-approval-prompt']});
  observe();

  for(const name of ['beforeinput','compositionstart','compositionupdate','input','compositionend'])
    listen(doc,name,ev=>{if(config.inputPriority&&composer?.contains(ev.target))typingUntil=performance.now()+320;},{capture:true,passive:true});
  listen(doc,'pointerdown',ev=>{
    const button=ev.target.closest?.('button');
    if(button&&composer?.contains(button)&&motion()==='ultra')animate(button,[{scale:1},{scale:.93},{scale:1}],{duration:280,easing:'ease-out'});
    if(composer?.contains(ev.target)&&!button)mascot.notify('ripple',{x:ev.clientX-composer.getBoundingClientRect().left});
  },{passive:true});
  listen(doc,'focusin',ev=>{if(!composer?.contains(ev.target)&&ev.target.closest?.(composerSel))switchScan()});
  listen(win,'resize',scheduleScan);
  function release(){
    clearTimeout(timer);cancelAnimationFrame(rescanId);timer=rescanId=0;
    observer.disconnect();resize.disconnect();for(const a of active)a.cancel();
    controls.destroy();tasks.destroy();feedback.clear();mascot.destroy();
    composer=pane=tail=null;dirty=true;streaming=false;
  }
  function refresh(){
    readingClock.apply();
    sleeping=!config.enabled||(doc.hidden&&config.deepSleep);
    if(sleeping){release();caret.destroy();return;}
    observe();scheduleScan();
  }
  listen(doc,'visibilitychange',()=>{refresh();if(!sleeping)caret.apply()});
  return {apply:refresh,preview:feedback.preview,destroy(){readingClock.stop();release();}};
}
