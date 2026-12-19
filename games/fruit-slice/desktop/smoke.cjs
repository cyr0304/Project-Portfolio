const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
exports.run=async({app,win,store,directory,phase})=>{
  fs.mkdirSync(directory,{recursive:true});const wc=win.webContents,errors=[];
  wc.on('console-message',(_event,level,message)=>{if(level===3)errors.push(message);});
  const js=code=>wc.executeJavaScript(code,true);
  async function wait(code){for(let i=0;i<200;i++){if(await js(code).catch(()=>false))return;await delay(50);}throw new Error('Smoke timeout: '+code);}
  async function swipe(points){const a=points[0],b=points.at(-1);wc.sendInputEvent({type:'mouseMove',x:Math.round(a.x-80),y:Math.round(a.y)});wc.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,x:Math.round(a.x-80),y:Math.round(a.y)});for(let i=1;i<=15;i++){wc.sendInputEvent({type:'mouseMove',x:Math.round(a.x-80+(b.x-a.x+160)*i/15),y:Math.round(a.y)});await delay(8);}wc.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,x:Math.round(b.x+80),y:Math.round(b.y)});await delay(60);}
  await wait('Boolean(window.__suika && document.querySelector("#loading").classList.contains("hidden"))');
  const checks=['packaged 3D renderer loaded'];
  if(phase==='party'){
    await js('__suika.start();__suika.fixture([]);__suika.setTime(39.99);__suika.advance(1.4);__suika.pause()');
    let s=await js('__suika.snapshot()');assert.equal(s.party.phase,'active');assert.ok(s.fruitCount>=12);assert.ok(s.party.shots>=5);assert.equal(s.lives,3);
    assert.equal((await js('__suika.fruits()')).some(f=>f.type==='bomb'),false);checks.push('packaged party emits dense fruit without bombs');
    const t=s.time;await delay(200);assert.equal((await js('__suika.snapshot()')).time,t);checks.push('party clock and spawns freeze on pause');
    await js('__suika.resume()');const f=(await js('__suika.fruits()')).find(f=>f.y>-3&&f.y<4);assert.ok(f);await swipe([f.screen]);await js('__suika.pause()');s=await js('__suika.snapshot()');assert.ok(s.party.sliced>0);checks.push('actual packaged mouse input slices launched party fruit');
    fs.writeFileSync(path.join(directory,'party.png'),(await wc.capturePage()).toPNG());
    await js('__suika.resume();__suika.advance(8.3);__suika.pause()');s=await js('__suika.snapshot()');assert.equal(s.party.phase,'idle');assert.equal(s.lives,3);assert.equal(s.missed,0);checks.push('party completes and protects its falling fruit from miss damage');
    const r=await js('suikaDesktop.records.list()');assert.equal(r.ok,true);assert.equal(r.data[0].score,s.score);assert.ok(r.data[0].score>0);checks.push('party score saved through native record store');
    assert.deepEqual(errors,[]);fs.writeFileSync(path.join(directory,'smoke-party.json'),JSON.stringify({ok:true,version:app.getVersion(),isPackaged:app.isPackaged,checks,errors,state:s},null,2));win.close();return;
  }
  if(phase==='play'){
    await js('window.__suika.start()');const points=await js('window.__suika.fixture(["watermelon","orange","kiwi"])');await swipe(points);
    let state=await js('window.__suika.snapshot()');assert.equal(state.sliced,3);assert.equal(state.combo,3);checks.push('actual packaged mouse input slices three fruits');
    await js('document.querySelector("#volume").value=42; document.querySelector("#volume").dispatchEvent(new Event("input"));window.__suika.pause()');
    const paused=await js('window.__suika.snapshot().time');await delay(200);assert.equal(await js('window.__suika.snapshot().time'),paused);checks.push('pause freezes game time');
    await js('window.__suika.resume();window.__suika.fixture(["orange","kiwi","orange"]);window.__suika.advance(5)');
    state=await js('window.__suika.snapshot()');assert.equal(state.mode,'over');
    let response=await js('window.suikaDesktop.records.list()');assert.equal(response.ok,true);assert.equal(response.data.length,1);assert.equal(response.data[0].status,'completed');assert.equal(response.data[0].score,state.score);checks.push('finished score committed to disk exactly once');
    await js('window.__suika.start()');await swipe(await js('window.__suika.fixture(["kiwi"])'));
    await js('window.__suika.setTime(23);window.__suika.pause();document.querySelector("#records").click()');
    await wait('!document.querySelector("#records-modal").classList.contains("hidden") && document.querySelectorAll("#records-body tr").length===2');checks.push('records dashboard shows completed and active runs');
  }else{
    const response=await js('window.suikaDesktop.records.list()');assert.equal(response.ok,true);assert.equal(response.data.length,2);assert.ok(response.data.some(r=>r.status==='completed'));assert.ok(response.data.some(r=>r.status==='closed'&&r.sliced===1&&r.durationSeconds>=23));assert.equal(await js('window.__suika.snapshot().settings.volume'),42);checks.push('records and settings survive a full process restart');checks.push('window close captured final in-progress snapshot');
    await js('document.querySelector("#records").click()');await wait('document.querySelectorAll("#records-body tr").length===2');
  }
  for(const format of ['csv','json']){const res=await js(`window.suikaDesktop.records.export(${JSON.stringify(format)})`);assert.equal(res.ok,true);assert.ok(fs.existsSync(res.path));}
  assert.ok(fs.readFileSync(path.join(directory,'records-export.csv'),'utf8').startsWith('\ufeff'));assert.equal(JSON.parse(fs.readFileSync(path.join(directory,'records-export.json'),'utf8')).runs.length,2);checks.push('native CSV and JSON exports verified');
  await wait('!document.querySelector("#records-modal").classList.contains("hidden") && document.querySelector("#records-modal").getBoundingClientRect().width > 700');
  await delay(200);
  fs.writeFileSync(path.join(directory,'records-'+phase+'.png'),(await wc.capturePage()).toPNG());
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(directory,'smoke-'+phase+'.json'),JSON.stringify({ok:true,phase,version:app.getVersion(),isPackaged:app.isPackaged,checks,errors,records:store.list()},null,2));
  win.close();
};
