import { chromium } from './qa-runtime.mjs';
import { mkdir,writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
await mkdir('artifacts',{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--no-first-run','--enable-webgl','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required']});
const context=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1});
const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
const checks=[];let reports={};
try {
  await page.goto('http://127.0.0.1:4187/?qa=1');
  await page.waitForFunction(()=>window.__suika&&document.querySelector('#loading').classList.contains('done'),{timeout:30000});
  await page.waitForTimeout(900);await page.screenshot({path:'artifacts/01-home-desktop.png'});checks.push('desktop 3D home rendered');
  await page.click('#howto');await page.waitForSelector('#help-modal:not(.hidden)');await page.keyboard.press('Escape');checks.push('help dialog and escape');
  await page.click('#start');await page.waitForTimeout(300);
  const fixture=await page.evaluate(()=>window.__suika.fixture());
  await page.mouse.move(fixture[0].x-90,fixture[0].y);await page.mouse.down();
  await page.mouse.move(fixture.at(-1).x+85,fixture.at(-1).y,{steps:18});await page.mouse.up();
  let state=await page.evaluate(()=>window.__suika.snapshot());assert.equal(state.sliced,3);assert.equal(state.combo,3);assert.ok(state.halves===6);assert.equal(state.perfects,1);checks.push('real pointer swipe slices three fruit, creates six halves, perfect melon and combo');
  await page.screenshot({path:'artifacts/02-combo-desktop.png'});
  await page.evaluate(()=>window.__suika.fixture(['orange']));
  await page.mouse.move(720,450);await page.mouse.down();await page.waitForTimeout(120);await page.mouse.up();
  state=await page.evaluate(()=>window.__suika.snapshot());assert.equal(state.sliced,3);checks.push('stationary click does not cut fruit');
  await page.keyboard.press('Space');const paused=await page.evaluate(()=>window.__suika.snapshot());assert.equal(paused.mode,'paused');await page.waitForTimeout(400);const paused2=await page.evaluate(()=>window.__suika.snapshot());assert.equal(paused.time,paused2.time);checks.push('keyboard pause freezes elapsed time');
  await page.click('#resume');
  await page.click('#settings');await page.locator('#gentle').check();await page.locator('#slowmo-setting').uncheck();await page.locator('#volume').fill('30');await page.click('#close-settings');
  state=await page.evaluate(()=>window.__suika.snapshot());assert.equal(state.mode,'playing');assert.equal(state.settings.gentle,true);assert.equal(state.settings.slowmo,false);checks.push('settings safely pause/resume and persist');
  await page.evaluate(()=>window.__suika.setTime(61));state=await page.evaluate(()=>window.__suika.snapshot());assert.equal(state.level,4);checks.push('difficulty follows survival time');
  const bomb=await page.evaluate(()=>window.__suika.fixture(['bomb']));await page.mouse.move(bomb[0].x-60,bomb[0].y);await page.mouse.down();await page.mouse.move(bomb[0].x+60,bomb[0].y,{steps:7});await page.mouse.up();
  state=await page.evaluate(()=>window.__suika.snapshot());assert.equal(state.lives,2);assert.equal(state.bombs,1);checks.push('bomb removes exactly one life');
  await page.evaluate(()=>{window.__suika.fixture(['orange','kiwi']);window.__suika.advance(5);});
  state=await page.evaluate(()=>window.__suika.snapshot());assert.equal(state.mode,'over');assert.equal(state.lives,0);assert.equal(state.missed,2);await page.screenshot({path:'artifacts/03-results.png'});checks.push('misses end run, results present');
  const savedBest=state.best;
  await page.click('#again');state=await page.evaluate(()=>window.__suika.snapshot());assert.equal(state.score,0);assert.equal(state.lives,3);assert.equal(state.sliced,0);checks.push('restart resets run');
  // Endurance at the final difficulty, using genuine pointer events to clear every live fruit.
  await page.evaluate(()=>{window.__suika.setTime(180);});
  const endAt=Date.now()+12000;let passes=0;
  while(Date.now()<endAt){const f=await page.evaluate(()=>window.__suika.fruits());for(const p of f){if(p.type==='bomb'||p.y< -3.7)continue;await page.mouse.move(p.screen.x-p.screenRadius*1.2,p.screen.y);await page.mouse.down();await page.mouse.move(p.screen.x+p.screenRadius*1.2,p.screen.y,{steps:2});await page.mouse.up();}await page.waitForTimeout(60);passes++;}
  reports.endurance=await page.evaluate(()=>window.__suika.snapshot());assert.equal(reports.endurance.mode,'playing');checks.push('maximum difficulty endurance with pointer slicing');
  await page.screenshot({path:'artifacts/04-gameplay-desktop.png'});
  await page.reload();await page.waitForFunction(()=>document.querySelector('#loading').classList.contains('done'));state=await page.evaluate(()=>window.__suika.snapshot());assert.ok(state.best>=savedBest);assert.equal(state.settings.volume,30);checks.push('best score and preferences survive reload');
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(500);await page.screenshot({path:'artifacts/05-home-mobile.png'});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.click('#start');
  const mf=await page.evaluate(()=>window.__suika.fixture(['watermelon']));
  await page.mouse.move(mf[0].x-65,mf[0].y);await page.mouse.down();await page.mouse.move(mf[0].x+65,mf[0].y,{steps:8});await page.mouse.up();
  state=await page.evaluate(()=>window.__suika.snapshot());assert.equal(state.sliced,1);await page.screenshot({path:'artifacts/06-gameplay-mobile.png'});checks.push('mobile layout and cut coordinate mapping');
  // Real touchscreen pointer path, with isPrimary and capture exercised through CDP.
  const touch=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});const tp=await touch.newPage();tp.on('pageerror',e=>errors.push(e.message));
  await tp.goto('http://127.0.0.1:4187/?qa=1');await tp.waitForFunction(()=>document.querySelector('#loading').classList.contains('done'));await tp.locator('#start').tap();
  const tf=await tp.evaluate(()=>window.__suika.fixture(['kiwi']));const client=await touch.newCDPSession(tp);
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:tf[0].x-60,y:tf[0].y}]});
  for(let i=1;i<=8;i++)await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:tf[0].x-60+i*15,y:tf[0].y}]});
  await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  const ts=await tp.evaluate(()=>window.__suika.snapshot());assert.equal(ts.sliced,1);checks.push('actual touch input cuts fruit');
  await touch.close();assert.deepEqual(errors,[]);reports={...reports,checks,errors,final:state};
  await writeFile('artifacts/browser-report.json',JSON.stringify(reports,null,2));console.log(JSON.stringify(reports,null,2));
} catch(error){await page.screenshot({path:'artifacts/qa-failure.png'}).catch(()=>{});await writeFile('artifacts/browser-report.json',JSON.stringify({checks,errors,error:error.stack},null,2));throw error;}finally{await browser.close();}
