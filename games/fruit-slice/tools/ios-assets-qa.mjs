import {chromium} from './qa-runtime.mjs';
import http from 'node:http';
import path from 'node:path';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const assets=path.resolve('ios/Suika/Game'),out='artifacts/ios-qa';await mkdir(out,{recursive:true});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.txt':'text/plain'};
const server=http.createServer(async(req,res)=>{try{const name=new URL(req.url,'http://local').pathname,file=path.resolve(assets,'.'+(name==='/'?'/index.html':name));if(!file.startsWith(assets+path.sep))throw Error('path');res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.end(await readFile(file));}catch{res.writeHead(404).end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']});
const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
const page=await context.newPage(),checks=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
// Tests the message contract only. This is not WKWebView, Swift or an iPhone runtime.
await context.addInitScript(()=>{window.iosPosts=[];window.cancelIOSShare=false;window.webkit={messageHandlers:{suikaIOS:{postMessage:m=>{iosPosts.push(m);if(m.action==='export')setTimeout(()=>window.__suikaIOSReply({id:m.id,result:{ok:true,canceled:window.cancelIOSShare}}),5);}}}};});
await context.addInitScript({path:'ios/Suika/ios-bridge.js'});
try{
  const url='http://127.0.0.1:'+server.address().port+'/?qa=1';await page.goto(url);await page.waitForFunction(()=>window.__suika&&document.querySelector('#loading').classList.contains('done'));
  assert.equal(await page.evaluate(()=>document.documentElement.classList.contains('ios-app')),true);checks.push('iOS staged assets and injected native bridge load');
  await page.locator('#start').tap();const f=await page.evaluate(()=>__suika.fixture()),c=await context.newCDPSession(page),left=f[0].x-52,right=f.at(-1).x+52;
  await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:left,y:f[0].y}]});for(let i=1;i<=12;i++)await c.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:left+(right-left)*i/12,y:f[0].y}]});await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  let state=await page.evaluate(()=>__suika.snapshot());assert.equal(state.sliced,3);assert.equal(state.score,55);assert.ok(await page.evaluate(()=>iosPosts.some(m=>m.action==='haptic')));
  await page.locator('#pause').tap();await page.waitForFunction(()=>__suika.snapshot().mode==='paused');const time=(await page.evaluate(()=>__suika.snapshot())).time;await page.waitForTimeout(200);assert.equal((await page.evaluate(()=>__suika.snapshot())).time,time);checks.push('touch combo, perfect cut, haptic message and immediate pause');
  await page.locator('#back-home').tap();await page.locator('#records').tap();await page.waitForFunction(()=>document.querySelector('#records-total').textContent==='1');await page.screenshot({path:out+'/records.png'});
  await page.locator('#export-json').tap();await page.waitForFunction(()=>document.querySelector('#records-message').textContent.includes('完成分享'));let body=await page.evaluate(()=>iosPosts.find(m=>m.action==='export'&&m.format==='json').body);assert.equal(JSON.parse(body).runs[0].score,55);
  await page.locator('#export-csv').tap();await page.waitForFunction(()=>window.iosPosts.some(m=>m.format==='csv'));body=await page.evaluate(()=>iosPosts.find(m=>m.format==='csv').body);assert.ok(body.startsWith('\ufeff'));assert.match(body,/主动结束/);
  await page.evaluate(()=>window.cancelIOSShare=true);await page.locator('#export-json').tap();await page.waitForFunction(()=>document.querySelector('#records-message').textContent.includes('取消'));checks.push('JSON/CSV body handed to native share bridge and completion/cancel callbacks handled');
  await page.reload();await page.waitForFunction(()=>document.querySelector('#loading').classList.contains('done'));await page.locator('#records').tap();await page.waitForFunction(()=>document.querySelector('#records-total').textContent==='1');checks.push('history persists across web content reload');await page.locator('#close-records').tap();
  await page.evaluate(()=>{__suika.start();__suika.fixture([]);__suika.setTime(39.99);__suika.advance(1.4);__suika.pause();});state=await page.evaluate(()=>__suika.snapshot());assert.equal(state.party.phase,'active');assert.ok(state.fruitCount>=10);assert.equal(state.lives,3);await page.evaluate(()=>__suika.resume());await page.screenshot({path:out+'/party.png'});await page.evaluate(()=>{__suika.advance(8.3);__suika.pause();});state=await page.evaluate(()=>__suika.snapshot());assert.equal(state.party.phase,'idle');assert.equal(state.lives,3);checks.push('fruit party retained with safe misses and repeat timer');
  await page.evaluate(()=>__suika.home());for(const size of [{width:320,height:640},{width:844,height:390},{width:1024,height:768}]){await page.setViewportSize(size);await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.ok(await page.locator('#start').isVisible());}checks.push('small iPhone, landscape and iPad viewport layouts fit');
  assert.deepEqual(errors,[]);const result={checks,errors,scope:'Desktop Edge touch emulation of staged iOS assets with fake WKScriptMessageHandler. Native build, WKWebView and iPhone validation pending.'};await writeFile(out+'/assets-report.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
}catch(e){await page.screenshot({path:out+'/failure.png'}).catch(()=>{});await writeFile(out+'/assets-report.json',JSON.stringify({checks,errors,error:e.stack},null,2));throw e;}finally{await browser.close();server.close();}
