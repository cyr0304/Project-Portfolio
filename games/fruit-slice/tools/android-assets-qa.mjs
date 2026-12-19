import {chromium} from './qa-runtime.mjs';
import http from 'node:http';
import path from 'node:path';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const assets=path.resolve('.sites/android-build/assets/game'),out='artifacts/android-qa';
await mkdir(out,{recursive:true});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.txt':'text/plain'};
const server=http.createServer(async(req,res)=>{try{const name=new URL(req.url,'http://local').pathname;const file=path.resolve(assets,'.'+(name==='/'?'/index.html':name));if(!file.startsWith(assets+path.sep))throw Error('path');res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.end(await readFile(file));}catch{res.writeHead(404).end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']});
const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
const page=await context.newPage(),errors=[],checks=[];
page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
// Only the Java bridge is stubbed here. SQLite and Android lifecycle need emulator/phone QA.
await context.addInitScript(()=>{window.AndroidRecords={
  write:json=>{const r=JSON.parse(json),rows=JSON.parse(localStorage.getItem('qa.native')||'[]'),i=rows.findIndex(x=>x.id===r.id);if(i<0)rows.push(r);else if(rows[i].status==='playing')rows[i]=r;localStorage.setItem('qa.native',JSON.stringify(rows));return JSON.stringify({ok:true,data:r});},
  list:()=>JSON.stringify({ok:true,data:JSON.parse(localStorage.getItem('qa.native')||'[]')}),
  haptic:()=>{},exportRecords:(format,id)=>setTimeout(()=>window.__suikaExportComplete(id,{ok:true,canceled:true}),0)
};});
try{
  await page.goto('http://127.0.0.1:'+server.address().port+'/?qa=1');await page.waitForFunction(()=>window.__suika&&document.querySelector('#loading').classList.contains('done'),{timeout:30000});
  assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('android-app')),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:out+'/assets-home.png'});checks.push('staged APK assets and mobile bridge render at 390 x 844');
  await page.locator('#sound').tap();await page.waitForTimeout(400);assert.equal((await page.evaluate(()=>__suika.snapshot())).settings.muted,true);checks.push('touch button activates once, without duplicate compatibility click');
  await page.locator('#start').tap();const f=await page.evaluate(()=>__suika.fixture(['watermelon','orange','kiwi']));const client=await context.newCDPSession(page),left=f[0].x-52,right=f.at(-1).x+52;
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:left,y:f[0].y}]});for(let i=1;i<=12;i++)await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:left+(right-left)*i/12,y:f[0].y}]});await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  const s=await page.evaluate(()=>__suika.snapshot());assert.equal(s.sliced,3);assert.equal(s.combo,3);assert.equal(s.perfects,1);checks.push('actual CDP touch cuts three fruits and awards perfect melon + combo');
  const pb=await page.locator('#pause').boundingBox();await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:pb.x+pb.width/2,y:pb.y+pb.height/2}]});await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForFunction(()=>__suika.snapshot().mode==='paused',null,{timeout:3000});const paused=await page.evaluate(()=>__suika.snapshot());await page.waitForTimeout(300);assert.equal((await page.evaluate(()=>__suika.snapshot())).time,paused.time);checks.push('touch pause freezes simulation immediately after a cut, including icon center hit');
  await page.evaluate(()=>suikaLifecycle.back());assert.equal((await page.evaluate(()=>__suika.snapshot())).mode,'home');
  let rows=await page.evaluate(()=>suikaMobile.records.list());assert.equal(rows.data.length,1);assert.equal(rows.data[0].score,s.score);assert.equal(rows.data[0].status,'abandoned');checks.push('mobile bridge saves final record via Android interface contract');
  await page.locator('#records').tap();assert.equal(await page.locator('#records-total').textContent(),'1');await page.screenshot({path:out+'/assets-records.png'});
  await page.locator('#export-json').tap();await page.waitForFunction(()=>document.querySelector('#records-message').textContent.includes('取消'));checks.push('export completion callback handled');await page.locator('#close-records').tap();
  for(const size of [{width:320,height:640},{width:844,height:390}]){await page.setViewportSize(size);await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(await page.locator('#start').isVisible(),true);await page.screenshot({path:out+`/assets-${size.width}x${size.height}.png`});}checks.push('320 px narrow and landscape layouts fit');
  assert.deepEqual(errors,[]);await writeFile(out+'/assets-report.json',JSON.stringify({checks,errors,scope:'Desktop Edge touch emulation of exact staged APK web assets. Java bridge stubbed; does not validate Android installation or SQLite.'},null,2));console.log(JSON.stringify({checks,errors},null,2));
}catch(e){await page.screenshot({path:out+'/assets-failure.png'}).catch(()=>{});await writeFile(out+'/assets-report.json',JSON.stringify({checks,errors,error:e.stack},null,2));throw e;}finally{await browser.close();server.close();}
