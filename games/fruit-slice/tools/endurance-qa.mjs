import { chromium } from './qa-runtime.mjs';
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--no-first-run','--enable-webgl','--ignore-gpu-blocklist']});
const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1});
const errors=[];page.on('pageerror',e=>errors.push(e.message));const snapshots=[];
try {
  await page.goto('http://127.0.0.1:4187/?qa=1');await page.waitForFunction(()=>document.querySelector('#loading').classList.contains('done'));
  await page.click('#start');const started=Date.now();let nextSample=10;
  while(Date.now()-started<182000){
    const live=await page.evaluate(()=>window.__suika.fruits());
    for(const f of live){
      if(f.type==='bomb'||f.y< -3.8)continue;
      // A short horizontal cut through the center leaves nearby hazards untouched.
      const chord=Math.max(5,f.screenRadius*.25);
      if(live.some(b=>b.type==='bomb'&&Math.hypot(f.screen.x-b.screen.x,f.screen.y-b.screen.y)<b.screenRadius+chord+8))continue;
      await page.mouse.move(f.screen.x-chord,f.screen.y);await page.mouse.down();await page.mouse.move(f.screen.x+chord,f.screen.y,{steps:2});await page.mouse.up();
    }
    if((Date.now()-started)/1000>=nextSample){const s=await page.evaluate(()=>window.__suika.snapshot());snapshots.push(s);console.log(JSON.stringify({second:nextSample,score:s.score,lives:s.lives,level:s.level,geometries:s.geometries,textures:s.textures,mode:s.mode}));assert.equal(s.mode,'playing');nextSample+=10;}
    await page.waitForTimeout(80);
  }
  const final=await page.evaluate(()=>window.__suika.snapshot());assert.ok(final.time>=180);assert.equal(final.mode,'playing');assert.equal(final.bombs,0);assert.equal(final.missed,0);assert.deepEqual(errors,[]);
  const geometryCounts=snapshots.slice(3).map(s=>s.geometries),textureCounts=snapshots.slice(3).map(s=>s.textures);
  assert.ok(Math.max(...geometryCounts)-Math.min(...geometryCounts)<=4);assert.ok(Math.max(...textureCounts)-Math.min(...textureCounts)<=2);
  await page.screenshot({path:'artifacts/07-three-minute-run.png'});await writeFile('artifacts/endurance-report.json',JSON.stringify({wallSeconds:(Date.now()-started)/1000,final,snapshots,errors,notes:'Headless Edge with real pointer events; FPS is headless rendering throughput, not a desktop monitor frame-rate guarantee.'},null,2));
  console.log('PASS: three-minute real-time run, no missed fruits, no bomb hits, no JavaScript errors, bounded GPU resource counts.');
}catch(e){await page.screenshot({path:'artifacts/endurance-failure.png'});await writeFile('artifacts/endurance-report.json',JSON.stringify({snapshots,errors,error:e.stack},null,2));throw e;}finally{await browser.close();}
