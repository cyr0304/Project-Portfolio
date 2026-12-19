import {createRequire} from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const phase=process.argv[2]||'after';
assert.ok(['before','after'].includes(phase));
const out=path.resolve(`artifacts/city-qa/phase2/${phase}`);fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
const report={phase,method:'Seeded manual 60 Hz steps; RAF held. 3 x 18 frames per scene after 12 warmup frames; WebGL finish per batch. Wall time includes simulation + rendering, not real-time FPS.',cases:[],checks:[],errors:[]};
try{
 for(const width of [1360,390]){
  const context=await browser.newContext({viewport:{width,height:width===390?844:880},deviceScaleFactor:width===390?3:1});
  await context.addInitScript(()=>{window.requestAnimationFrame=()=>0;let seed=20261102;Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};});
  const page=await context.newPage();page.on('pageerror',e=>report.errors.push(e.message));
  await page.goto('http://127.0.0.1:4175/?qa=1');await page.waitForFunction(()=>globalThis.__counselQA&&document.getElementById('loading').hidden);
  for(const boost of [false,true]){
   const result=await page.evaluate(async({boost})=>{
    const game=__counselQA,canvas=document.getElementById('world'),gl=canvas.getContext('webgl2');
    game.scenario({progress:550,lane:1,elapsed:100,powers:boost?{boost:30}:{},entities:[{type:'oncoming',lane:0,s:610},{type:'taxi',lane:2,s:588},{type:'bus',lane:0,s:635},{type:'npc',lane:2,s:650,offset:7.2},{type:'train',lane:2,s:690}]});
    game.step(.2);gl.finish();const batches=[];
    for(let n=0;n<3;n++){const start=performance.now();for(let f=0;f<18;f++)game.step(1/60);gl.finish();batches.push((performance.now()-start)/18);await new Promise(resolve=>setTimeout(resolve,0));}
    const ext=gl.getExtension('WEBGL_debug_renderer_info');return {batchesMs:batches,medianMs:[...batches].sort((a,b)=>a-b)[1],gpu:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unknown',pixelRatio:canvas.width/innerWidth,state:game.inspect()};
   },{boost});
   assert.ok(result.pixelRatio<=1.75);assert.equal(result.state.health,3);
   if(phase==='after'){assert.ok(result.state.visual.speedAmount>=(boost?.5:0));assert.ok(result.state.visual.speedAmount<=1);assert.ok(result.state.visual.speedParticles<=20);assert.ok(result.state.visual.trailOpacity<=.13);assert.equal(result.state.visual.shadowMapSize,2048);}
   const name=`${width}-${boost?'boost':'cruise'}`;
   await page.screenshot({path:path.join(out,`${name}.png`)});report.cases.push({name,...result});
   if(phase==='after'){
    await page.evaluate(()=>document.getElementById('pause').click());
    const first=await page.evaluate(()=>__counselQA.inspect().visual);await page.waitForTimeout(150);const second=await page.evaluate(()=>__counselQA.inspect().visual);
    assert.deepEqual(first,second);
   }
  }
  if(phase==='after'){
   // Above the street and around route recycling: no floor-attached speed ribbon.
   for(const progress of [280,755,765]){
    const state=await page.evaluate(progress=>{__counselQA.scenario({progress,powers:{boost:10,flight:10},entities:[]});return __counselQA.step(.4);},progress);
    assert.equal(state.visual.trailVisible,false);await page.screenshot({path:path.join(out,`${width}-flight-${progress}.png`)});
   }
   for(const [name,options,seconds] of [
    ['roof',{progress:90,lane:2,powers:{boost:8},entities:[{type:'train',lane:2,s:119}]},.9],
    ['gap',{progress:550,powers:{boost:8},entities:[{type:'gap',lane:0,s:556}]},.1],
    ['jump',{progress:550,jump:1,vy:6,powers:{boost:8},entities:[]},.2]
   ]){
    const result=await page.evaluate(({options,seconds})=>{__counselQA.scenario(options);return __counselQA.step(seconds);},{options,seconds});
    assert.equal(result.visual.trailVisible,false,name);if(name==='roof')assert.equal(result.support,true);
    report.checks.push(`${width}-${name}-no-floating-trail`);await page.screenshot({path:path.join(out,`${width}-${name}.png`)});
   }
   // Repeated updates must reuse the same GPU buffers and pooled particle slots.
   const reuse=await page.evaluate(()=>{__counselQA.scenario({progress:550,elapsed:110,powers:{boost:30},entities:[],pursuit:{next:1000}});__counselQA.step(.3);const before=__counselQA.inspect().visual;const state=__counselQA.step(8);return {before,after:state.visual,particles:state.particles};});
   assert.equal(reuse.before.geometries,reuse.after.geometries);assert.equal(reuse.before.textures,reuse.after.textures);assert.ok(reuse.particles<=100);report.checks.push(`${width}-buffers-reused`);
  }
  await context.close();
 }
 if(phase==='after'){
  // Actual animation frames verify pause, beyond the deterministic screenshot run.
  const context=await browser.newContext({viewport:{width:1360,height:880}}),page=await context.newPage();
  page.on('pageerror',e=>report.errors.push(e.message));await page.goto('http://127.0.0.1:4175/?qa=1');await page.waitForFunction(()=>globalThis.__counselQA&&document.getElementById('loading').hidden);
  await page.evaluate(()=>__counselQA.scenario({progress:550,elapsed:110,powers:{boost:30},entities:[],pursuit:{next:1000}}));
  await page.waitForFunction(()=>__counselQA.inspect().visual.speedAmount>.8);
  const paused=await page.evaluate(()=>{document.getElementById('pause').click();const s=__counselQA.inspect();return {visual:s.visual,particles:s.particles,progress:s.progress};});
  await page.waitForTimeout(300);const later=await page.evaluate(()=>{const s=__counselQA.inspect();return {visual:s.visual,particles:s.particles,progress:s.progress};});
  assert.deepEqual(later,paused);report.checks.push('live-RAF-pause-freezes-effects');await context.close();
 }
 report.ok=report.errors.length===0;
}catch(e){report.ok=false;report.errors.push(e.stack||String(e));}
finally{await browser.close();fs.writeFileSync(path.join(out,'visual-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({ok:report.ok,cases:report.cases.map(({name,medianMs,pixelRatio,gpu})=>({name,medianMs,pixelRatio,gpu})),errors:report.errors},null,2));if(!report.ok)process.exitCode=1;}
