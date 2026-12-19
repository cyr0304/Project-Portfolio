function inactiveSurface(node) {
  const selector='[hidden],[data-app-shell-active-page="false"],[aria-hidden="true"]';
  for(let mask=node.closest(selector);mask;mask=mask.parentElement?.closest(selector)) {
    if (mask.hidden || mask.getAttribute('data-app-shell-active-page')==='false') return true;
    if (mask.id!=='root' && !(mask.hasAttribute('data-aria-hidden') && doc.body.hasAttribute('data-scroll-locked'))) return true;
  }
  return false;
}
function mountReadingClock(change) {
  const delay=4800;
  let timer=0, deadline=0, enabled=false, reading=false;
  function expire() {
    timer=0;
    const left=deadline-performance.now();
    if (left>1) { timer=setTimeout(expire,left); return; }
    reading=true; change(true);
  }
  function touch() {
    if (!enabled || doc.hidden) return;
    deadline=performance.now()+delay;
    if (!timer) timer=setTimeout(expire,delay);
    if (reading) { reading=false; change(false); }
  }
  function stop() {
    clearTimeout(timer); timer=0; enabled=false;
    if (reading) { reading=false; if(!disposed) change(false); }
  }
  function apply() {
    if (!config.enabled || doc.hidden || !config.onDemand) return stop();
    enabled=true; touch();
  }
  for(const type of ['pointerdown','pointermove','keydown','beforeinput','compositionend','wheel','touchstart'])
    listen(doc,type,touch,{passive:true,capture:true});
  listen(win,'focus',touch);
  listen(doc,'visibilitychange',apply);
  return {apply,touch,stop};
}
