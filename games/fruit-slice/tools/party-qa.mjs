import {chromium} from './qa-runtime.mjs';
import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const server=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'4193'},stdio:'ignore',windowsHide:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let browser;const checks=[],errors=[],reports=[];
await mkdir('artifacts/party-1.3.0',{recursive:true});
try{
  for(let i=0;i<50;i++){try{if((await fetch('http://127.0.0.1:4193/health')).ok)break;}catch{}await sleep(100);}
  browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']});
  for(const mobile of [false,true]){
    const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1380,height:900},isMobile:mobile,hasTouch:mobile});const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
    await page.goto('http://127.0.0.1:4193/?qa=1');await page.waitForFunction(()=>window.__suika&&document.querySelector('#loading').classList.contains('done'));
    await page.evaluate(()=>{__suika.start();__suika.fixture([]);__suika.setTime(36.9);__suika.advance(.15);__suika.pause();});
    assert.match(await page.locator('#party-title').textContent(),/3 秒后/);assert.ok(await page.locator('#party-banner').isVisible());
    await page.screenshot({path:`artifacts/party-1.3.0/${mobile?'mobile':'desktop'}-warning.png`});
    await page.evaluate(()=>{__suika.resume();__suika.fixture(['bomb']);__suika.setTime(39.99);__suika.advance(.05);__suika.pause();});
    let state=await page.evaluate(()=>__suika.snapshot());assert.equal(state.party.phase,'active');assert.equal(state.lives,3);assert.equal((await page.evaluate(()=>__suika.fruits())).some(f=>f.type==='bomb'),false);
    const frozen=state.time;await sleep(250);state=await page.evaluate(()=>__suika.snapshot());assert.equal(state.time,frozen);assert.equal(state.party.shots,1);
    await page.evaluate(()=>{__suika.resume();__suika.advance(1.3);__suika.pause();});
    state=await page.evaluate(()=>__suika.snapshot());assert.ok(state.party.shots>=5);assert.ok(state.fruitCount>=10);assert.ok(state.fruitCount<=(mobile?36:54));
    await page.evaluate(()=>__suika.resume());await page.screenshot({path:`artifacts/party-1.3.0/${mobile?'mobile':'desktop'}-active.png`});await page.evaluate(()=>__suika.pause());
    // Cut actual launched party fruit with real mouse/touch input.
    await page.evaluate(()=>__suika.resume());const fruit=(await page.evaluate(()=>__suika.fruits())).find(f=>f.y>-3&&f.y<4);assert.ok(fruit);
    if(mobile){const c=await context.newCDPSession(page),r=fruit.screenRadius;await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:fruit.screen.x-r*1.2,y:fruit.screen.y}]});for(let i=1;i<=8;i++)await c.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:fruit.screen.x-r*1.2+r*2.4*i/8,y:fruit.screen.y}]});await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
    else{await page.mouse.move(fruit.screen.x-fruit.screenRadius*1.2,fruit.screen.y);await page.mouse.down();await page.mouse.move(fruit.screen.x+fruit.screenRadius*1.2,fruit.screen.y,{steps:8});await page.mouse.up();}
    await page.evaluate(()=>__suika.pause());state=await page.evaluate(()=>__suika.snapshot());assert.ok(state.party.sliced>0);assert.ok(state.score>0);
    await page.evaluate(()=>{__suika.resume();__suika.advance(8.3);__suika.pause();});state=await page.evaluate(()=>__suika.snapshot());assert.equal(state.party.phase,'idle');assert.equal(state.lives,3);assert.equal(state.missed,0);assert.ok(state.party.shots>=20);assert.equal(await page.locator('#party-banner').isVisible(),false);
    await page.evaluate(()=>{__suika.resume();__suika.fixture([]);__suika.setTime(79.99);__suika.advance(.05);__suika.pause();});assert.equal((await page.evaluate(()=>__suika.snapshot())).party.cycle,2);
    await page.evaluate(()=>__suika.home());assert.equal(await page.locator('#party-banner').isVisible(),false);await page.evaluate(()=>{__suika.start();__suika.pause();});state=await page.evaluate(()=>__suika.snapshot());assert.equal(state.party.shots,0);assert.equal(state.party.phase,'idle');
    await page.evaluate(()=>{__suika.resume();__suika.fixture(['orange','kiwi','orange']);__suika.advance(5);});assert.equal((await page.evaluate(()=>__suika.snapshot())).mode,'over');
    reports.push({mobile,state});checks.push(`${mobile?'touch/mobile':'mouse/desktop'}: warning, burst cadence, no bombs, pause, genuine slice, protected misses after party, second cycle, reset and normal miss damage`);await context.close();
  }
  assert.deepEqual(errors,[]);await writeFile('artifacts/party-1.3.0/report.json',JSON.stringify({checks,errors,reports},null,2));console.log(JSON.stringify({checks,errors},null,2));
}finally{await browser?.close();server.kill();}
