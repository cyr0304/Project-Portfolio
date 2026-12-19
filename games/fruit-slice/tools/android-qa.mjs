import {execFileSync} from 'node:child_process';
import {writeFileSync,mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
const root=process.cwd(),out=path.join(root,'artifacts/android-qa'),serial='emulator-5572';
const adbPath=path.join(root,'.sites/android-toolchain/platform-tools/adb.exe');
const adb=(...args)=>execFileSync(adbPath,['-s',serial,...args],{encoding:'utf8',timeout:90000}).trim();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const checks=[],errors=[];let ws,nextId=0;const pending=new Map();
mkdirSync(out,{recursive:true});
async function connect(){
  const pid=adb('shell','pidof','com.suika.fruitslice');assert.match(pid,/^\d+$/);
  adb('forward','tcp:9227','localabstract:webview_devtools_remote_'+pid);
  let targets;
  for(let i=0;i<60;i++){try{targets=await (await fetch('http://127.0.0.1:9227/json')).json();if(targets.length)break;}catch{}await sleep(1000);}
  assert.ok(targets?.length,'WebView debugging target');
  ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
  ws.onmessage=event=>{const m=JSON.parse(event.data);if(m.id){const p=pending.get(m.id);if(p){clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(new Error(JSON.stringify(m.error))):p.resolve(m.result);}}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);};
  await send('Runtime.enable');
  for(let i=0;i<90;i++){if(await evaluate('Boolean(window.__suika&&document.querySelector("#loading").classList.contains("done"))'))return;const failure=await evaluate('document.querySelector("#error-message").textContent');if(await evaluate('!document.querySelector("#error").classList.contains("hidden")'))throw new Error(failure);await sleep(1000);}
  throw new Error('Game did not load');
}
function send(method,params={}){return new Promise((resolve,reject)=>{const id=++nextId;const timer=setTimeout(()=>{pending.delete(id);reject(new Error('CDP timeout: '+method));},45000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));});}
async function evaluate(expression){const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;}
const state=()=>evaluate('__suika.snapshot()');
const rows=()=>evaluate('suikaMobile.records.list().then(r=>{if(!r.ok)throw new Error(r.error);return r.data})');
async function screenshot(name){writeFileSync(path.join(out,name),execFileSync(adbPath,['-s',serial,'exec-out','screencap','-p'],{timeout:45000}));}
async function relaunch(){ws?.close();adb('shell','am','force-stop','com.suika.fruitslice');adb('shell','am','start','-W','-n','com.suika.fruitslice/.MainActivity','--ez','suika_qa','true');await connect();}
async function swipe(types){
  const f=await evaluate(`__suika.fixture(${JSON.stringify(types)})`),first=f[0],last=f.at(-1);
  const start=Math.max(8,first.x-55),end=last.x+55;
  await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:start,y:first.y}]});
  for(let i=1;i<=10;i++)await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:start+(end-start)*i/10,y:first.y}]});
  await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
}
try{
  assert.equal(adb('shell','getprop','sys.boot_completed'),'1');
  adb('install','-r',path.join(root,'发布包/Android/西瓜切水果-1.3.0-安卓安装包.apk'));checks.push('release APK installed on isolated Android 15 emulator');
  adb('shell','input','keyevent','82');await relaunch();
  assert.equal(await evaluate('Boolean(window.AndroidRecords&&window.suikaMobile)'),true);
  assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false);
  await screenshot('01-home.png');checks.push('offline native WebView renders home and native record bridge');
  await evaluate('document.querySelector("#start").click()');await swipe(['watermelon','orange','kiwi']);
  let s=await state();assert.equal(s.sliced,3);assert.equal(s.combo,3);assert.equal(s.perfects,1);assert.equal(s.halves,6);
  await evaluate('__suika.pause()');await screenshot('02-touch-combo.png');checks.push('CDP touchscreen swipe slices three fruits, perfect watermelon and combo');
  await evaluate('__suika.resume()');adb('shell','input','keyevent','3');await sleep(1500);
  adb('shell','am','start','-W','-n','com.suika.fruitslice/.MainActivity','--ez','suika_qa','true');await sleep(500);
  const p=await state();assert.equal(p.mode,'paused');await sleep(600);assert.equal((await state()).time,p.time);checks.push('Android HOME pauses simulation and foreground stays paused');
  adb('shell','input','keyevent','4');await sleep(600);assert.equal((await state()).mode,'home');
  let all=await rows();assert.ok(all.some(r=>r.status==='abandoned'&&r.sliced===3));checks.push('Android Back returns home and archives score in SQLite');
  await evaluate('__suika.start()');await swipe(['orange']);await evaluate('__suika.setTime(23);__suika.pause()');
  const before=(await rows()).find(r=>r.status==='playing');assert.ok(before);assert.equal(before.score,10);assert.equal(before.durationSeconds,23);
  await relaunch();all=await rows();const recovered=all.find(r=>r.id===before.id);assert.equal(recovered.status,'interrupted');assert.equal(recovered.score,10);assert.equal(recovered.durationSeconds,23);checks.push('SQLite checkpoint survives force-stop and recovers as interrupted');
  await evaluate('__suika.start();__suika.fixture(["orange","kiwi","orange"]);__suika.advance(5)');assert.equal((await state()).mode,'over');
  assert.ok((await rows()).some(r=>r.status==='completed'&&r.missed===3));checks.push('completed run persists with final counters');
  await evaluate('document.querySelector("#result-records").click()');await sleep(400);assert.ok(Number(await evaluate('document.querySelector("#records-total").textContent'))>=3);
  await screenshot('03-records.png');checks.push('native history list displayed');
  await evaluate('document.querySelector("#export-json").click()');await sleep(1800);await screenshot('04-export-picker.png');
  const top=adb('shell','dumpsys','activity','activities');assert.match(top,/com\.android\.documentsui/);checks.push('JSON export opens Android system document picker');
  adb('shell','input','keyevent','4');await sleep(600);assert.match(await evaluate('document.querySelector("#records-message").textContent'),/取消/);checks.push('cancel export returns result to game');
  assert.deepEqual(errors,[]);
  writeFileSync(path.join(out,'runtime-report.json'),JSON.stringify({checks,errors,records:await rows(),testedAt:new Date().toISOString(),device:'Android 15 x86_64 software emulator; no physical phone tested'},null,2));
  console.log(JSON.stringify({checks,errors},null,2));
}catch(e){await screenshot('failure.png').catch(()=>{});writeFileSync(path.join(out,'runtime-report.json'),JSON.stringify({checks,errors,error:e.stack},null,2));throw e;}finally{ws?.close();}
