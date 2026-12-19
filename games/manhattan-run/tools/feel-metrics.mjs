import {createRequire} from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

// Same runtime and browser as browser-city-qa.mjs; no network dependencies.
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const phase=process.argv[2]??'before';
if(!['before','after'].includes(phase))throw Error('Usage: node tools/feel-metrics.mjs before|after');
const output=path.resolve(`artifacts/city-qa/phase1-${phase}.json`);
if(phase==='before'&&fs.existsSync(output)&&JSON.parse(fs.readFileSync(output,'utf8')).ok)throw Error('Baseline already exists; preserve it or explicitly archive it before another baseline run.');
fs.mkdirSync(path.dirname(output),{recursive:true});
const files=['dist/engine.js','dist/rules.mjs'];
const sources=Object.fromEntries(files.map(file=>[file,fs.readFileSync(file,'utf8')]));
const report={phase,createdAt:new Date().toISOString(),url:'http://127.0.0.1:4175/?qa=1',
 methodology:{fps:60,dt:1/60,repeats:3,laneAlignedMetres:.05,collisionOffsets:[.6,.9,1.2],
  clock:'RAF held at boot; scenario/action/step/inspect, synchronous 60 Hz physics + camera + particles',
  audio:'Native Web Audio oscillator.start observed with sound enabled; triggers, not acoustic loudness',
  camera:'Position and look residuals, fitted per-step exponential rate, paired lane/control response',
  units:'seconds, metres, metres/second; frames are simulation ticks, not wall-clock FPS'},
 sourceSha256:Object.fromEntries(files.map(file=>[file,createHash('sha256').update(sources[file]).digest('hex')])),
 parameters:{jumpVy:sources['dist/engine.js'].match(/vy=jumps===0\?([\d.]+):([\d.]+)/)?.slice(1).map(Number),
  gravity:Number(sources['dist/engine.js'].match(/vy-=([\d.]+)\*dt/)[1]),
  slideSeconds:Number(sources['dist/engine.js'].match(/stats.slides\+\+;slide=([\d.]+)/)[1]),
  slamVy:Number(sources['dist/engine.js'].match(/if\(jump>0\)vy=(-?[\d.]+)/)[1]),
  laneRate:Number(sources['dist/rules.mjs'].match(/Math.exp\(-([\d.]+)\*dt\)/)[1]),
  damageInvulnerableSeconds:Number(sources['dist/engine.js'].match(/slow=1.5;invulnerable=([\d.]+)/)[1]),
  cameraPositionRate:Number(sources['dist/engine.js'].match(/camera.position.lerp\(target,1-Math.exp\(-dt\*([\d.]+)\)/)[1]),
  cameraLookRate:Number(sources['dist/engine.js'].match(/lookTarget.lerp\(cameraLookTarget,1-Math.exp\(-dt\*([\d.]+)\)/)[1])},errors:[]};
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required']});
try{
 const context=await browser.newContext({viewport:{width:1360,height:880},locale:'zh-CN'});
 await context.addInitScript(()=>{
  // No wall-clock RAF can race a manual step. Math.random makes particles repeatable.
  window.requestAnimationFrame=()=>0;let seed=20261102;
  Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  window.__feelAudio=[];
  const proto=(window.AudioContext||window.webkitAudioContext).prototype,create=proto.createOscillator;
  proto.createOscillator=function(...args){const o=create.apply(this,args),start=o.start,set=o.frequency.setValueAtTime;let frequency=null;
   o.frequency.setValueAtTime=function(value,...a){frequency=value;return set.call(this,value,...a);};
   o.start=function(...a){window.__feelAudio.push({frequency,contextState:o.context.state});return start.apply(this,a);};return o;};
 });
 const page=await context.newPage();page.on('pageerror',e=>report.errors.push(e.message));
 await page.goto(report.url);await page.waitForFunction(()=>globalThis.__counselQA&&document.getElementById('loading').hidden);
 // Prevent accidentally measuring another checkout's server on the same port.
 for(const file of files){const response=await context.request.get(report.url.replace('?qa=1','')+file.replace('dist/',''));assert.equal(await response.text(),sources[file],`Server source differs: ${file}`);}
 await page.locator('#sound').click();
 report.runs=await page.evaluate(()=>{
  const qa=__counselQA,dt=1/60,round=n=>Number(n.toFixed(6)),frames=t=>Math.round(t/dt);
  const inspect=()=>qa.inspect(),step=()=>qa.step(dt),reset=(o={})=>{qa.scenario({progress:80,lane:1,pursuit:{next:1000},entities:[],...o});window.__feelAudio.length=0;};
  const ticks=n=>{let s=inspect();for(let i=0;i<n;i++)s=step();return s;};
  function jumpTest(double=false,slam=false){reset();qa.action('jump');let s=inspect();const initialVy=s.vy,trace=[],audioStart=__feelAudio.length;let slamInfo=null,landing=null;
   for(let f=1;f<=150;f++){
    if(f===13&&double){qa.action('jump');const second=inspect();qa.action('jump');if(inspect().stats.jumps!==2)throw Error('Third jump accepted');trace.push({event:'double',frame:12,y:second.jump,vy:second.vy});}
    if(f===13&&slam){qa.action('slide');slamInfo={triggerFrame:12,height:inspect().jump,commandVy:inspect().vy};}
    const before=inspect(),sounds=__feelAudio.length;s=step();trace.push({frame:f,y:round(s.jump),vy:round(s.vy)});
    if(before.jump>0&&s.jump===0&&!s.support){landing={frame:f,timeSeconds:round(f*dt),shake:s.shake,particlesAdded:s.feedback.particlesSpawned-before.feedback.particlesSpawned,soundTriggers:__feelAudio.length-sounds,sounds:__feelAudio.slice(sounds)};break;}
   }
   const samples=trace.filter(p=>'y' in p),peak=samples.reduce((a,b)=>b.y>a.y?b:a),reach=h=>samples.find(p=>p.y>=h)?.frame??null;
   if(!landing)throw Error('No ground landing');
   const beforeSettled=inspect(),settledAudio=__feelAudio.length;ticks(6);const settled=inspect();
   const afterLanding={extraBursts:settled.feedback.bursts-beforeSettled.feedback.bursts,extraSounds:__feelAudio.length-settledAudio,shakeAfter100ms:round(settled.shake)};
   return {initialVy,airtimeFrames:landing.frame,airtimeSeconds:landing.timeSeconds,peakMetres:peak.y,peakFrame:peak.frame,peakSeconds:round(peak.frame*dt),firstFrameMetres:samples[0].y,
    barrierClearFrame:reach(1.05),barrierClearSeconds:reach(1.05)*dt,clearBarrierFrames:samples.filter(p=>p.y>=1.05).length,
    jumpCount:s.stats.jumps,doubleJumpCount:s.stats.doubleJumps,postTakeoffSoundTriggers:__feelAudio.length-audioStart,
    slam:slamInfo?{...slamInfo,firstStepVy:trace.find(p=>p.frame===13).vy,timeToGroundSeconds:round((landing.frame-12)*dt)}:null,landing,afterLanding,trace};
  }
  function slideTest(){reset();qa.action('slide');const duration=inspect().slide;let endFrame=0;while(inspect().slide>1e-9&&endFrame<120){step();endFrame++;}
   const beamContacts=[.7,.75,.8,.85,.9,55/60,56/60,.95,1].map(time=>{reset({entities:[{type:'beam',lane:1,s:80+16*time+1}]});qa.action('slide');let s=ticks(Math.ceil(time*60-1e-8)+10);return {contactSeconds:round(time),clearanceSeconds:round(time+2/16),hit:s.health<3,health:s.health};});
   return {commandSeconds:duration,durationFrames:endFrame,durationSeconds:round(endFrame*dt),beamContacts};
  }
  function laneTest(action='right',start=1,repeats=1){reset({lane:start});for(let i=0;i<repeats;i++)qa.action(action);let s=inspect(),target=[-3.2,0,3.2][s.lane],trace=[],aligned=null;
   const preStepX=s.x;for(let f=1;f<=90;f++){s=step();trace.push({frame:f,x:round(s.x),errorMetres:round(Math.abs(s.x-target))});if(Math.abs(s.x-target)<=.05){aligned=f;break;}}
   if(!aligned)throw Error('Lane did not align');return {startLane:start,targetLane:s.lane,preStepX,firstStepX:trace[0].x,alignedFrames:aligned,alignedSeconds:round(aligned*dt),trace};}
  function collisions(){return ['barrier','car','beam','npc'].flatMap(type=>[.6,.9,1.2].flatMap(offset=>[-1,1].map(sign=>{
   // NPC starts at its supplied offset and does not activate until tested contact.
   reset({entities:[{type,lane:1,s:81,offset:sign*offset,...(type==='npc'?{urban:false}: {})}]});const s=ticks(12);
   return {type,offset:sign*offset,hit:s.health<3,health:s.health,collisions:s.stats.collisions};
  })));}
  function immunity(){reset({entities:[{type:'barrier',lane:1,s:81}]});let s=step(),duration=s.invulnerable;let f=0;while(inspect().invulnerable>1e-9&&f<240){step();f++;}return {onHitSeconds:duration,remainingFrames:f,collisions:inspect().stats.collisions};}
  const runs=[];for(let i=0;i<3;i++)runs.push({jump:jumpTest(),doubleJump:jumpTest(true),airSlide:jumpTest(false,true),slide:slideTest(),laneRight:laneTest(),laneLeft:laneTest('left'),twoLane:laneTest('right',0,2),collisions:collisions(),immunity:immunity()});return runs;
 });
 // Measure camera response twice from the identical boot pose; paired subtraction
 // removes route curvature, leaving only the lane-driven camera response.
 const cameraRuns=[];
 for(const move of [false,true]){
  await page.reload();await page.waitForFunction(()=>globalThis.__counselQA&&document.getElementById('loading').hidden);
  cameraRuns.push(await page.evaluate(move=>{const qa=__counselQA;qa.scenario({progress:0,lane:1,pursuit:{next:1000},entities:[]});qa.step(1);if(move)qa.action('right');const trace=[{frame:0,...qa.inspect().camera}];
   for(let frame=1;frame<=120;frame++){qa.step(1/60);trace.push({frame,...qa.inspect().camera});}return trace;},move));
 }
 const [control,moved]=cameraRuns,dt=1/60,round=n=>Number(n.toFixed(6));
 function fitRate(field,target){const estimates=[];for(let i=1;i<control.length;i++)for(let j=0;j<3;j++){const delta=control[i][target][j]-control[i-1][field][j];if(Math.abs(delta)>.00001){const a=(control[i][field][j]-control[i-1][field][j])/delta;if(a>0&&a<1)estimates.push(-Math.log(1-a)/dt);}}return estimates.reduce((a,b)=>a+b,0)/estimates.length;}
 const posRate=fitRate('position','target'),lookRate=fitRate('look','lookTarget'),response=control.map((s,i)=>({frame:i,seconds:round(i*dt),positionDeltaX:round(moved[i].position[0]-s.position[0]),lookDeltaMetres:round(Math.hypot(...moved[i].look.map((v,j)=>v-s.look[j])))}));
 const settle=(field,total)=>response.find(p=>p[field]>=total*.9)?.frame;
 report.camera={measuredPositionRate:round(posRate),measuredLookRate:round(lookRate),staticPosition90Seconds:round(Math.log(10)/posRate),staticLook90Seconds:round(Math.log(10)/lookRate),
  lanePosition90Frames:settle('positionDeltaX',3.2*.13),laneLook90Frames:settle('lookDeltaMetres',3.2*.08),
  movingPositionMeanErrorMetres:round(control.slice(30).reduce((sum,s)=>sum+Math.hypot(...s.position.map((v,j)=>v-s.target[j])),0)/(control.length-30)),
  traces:{control,moved,response}};
 const first=report.runs[0];
 for(const run of report.runs.slice(1))assert.deepEqual(run,first,'Repeated physics/feedback measurement drifted');
 assert.ok(first.jump.peakMetres>1&&first.doubleJump.peakMetres>first.jump.peakMetres);
 assert.equal(first.doubleJump.doubleJumpCount,1);assert.equal(first.immunity.collisions,1);
 assert.ok(first.laneRight.firstStepX>0&&first.laneRight.firstStepX<3.2,'Lane change must interpolate');
 assert.ok(report.camera.lanePosition90Frames>1);
 if(phase==='after'){
  const before=JSON.parse(fs.readFileSync(path.join(path.dirname(output),'phase1-before.json'),'utf8')),b=before.runs[0];
  assert.ok(first.laneRight.alignedFrames<b.laneRight.alignedFrames&&first.twoLane.alignedFrames<b.twoLane.alignedFrames);
  assert.ok(first.jump.airtimeSeconds<b.jump.airtimeSeconds&&Math.abs(first.jump.peakMetres/b.jump.peakMetres-1)<.02);
  assert.ok(first.doubleJump.peakMetres>=b.doubleJump.peakMetres);
  assert.equal(first.slide.beamContacts.find(c=>c.contactSeconds===.9).hit,false);
  assert.equal(first.slide.beamContacts.find(c=>c.contactSeconds===.95).hit,true);
  for(const c of first.collisions)assert.equal(c.hit,Math.abs(c.offset)<(c.type==='npc'?.65:1.1));
  for(const name of ['jump','doubleJump','airSlide']){
   assert.ok(first[name].landing.shake>0&&first[name].landing.shake<.5);
   assert.equal(first[name].landing.particlesAdded,22);assert.equal(first[name].landing.soundTriggers,1);
   assert.equal(first[name].landing.sounds[0].frequency,110);assert.equal(first[name].landing.sounds[0].contextState,'running');
   assert.equal(first[name].afterLanding.extraBursts,0);assert.equal(first[name].afterLanding.extraSounds,0);
  }
  assert.ok(report.camera.staticPosition90Seconds<before.camera.staticPosition90Seconds);
  report.mutedLanding=await page.evaluate(()=>{
   const qa=__counselQA;qa.scenario({progress:80,pursuit:{next:1000},entities:[]});window.__feelAudio.length=0;
   // Reloaded camera page starts muted. Verify a landing still has visual feedback.
   qa.action('jump');for(let f=0;f<60;f++)qa.step(1/60);const landed=qa.inspect();
   qa.action('jump');return {soundTriggers:__feelAudio.length,particlesSpawned:landed.feedback.particlesSpawned,restartedJumpVy:qa.inspect().vy};
  });
  assert.equal(report.mutedLanding.soundTriggers,0);assert.equal(report.mutedLanding.particlesSpawned,22);assert.ok(report.mutedLanding.restartedJumpVy>0);
 }
 assert.deepEqual(report.errors,[]);
 report.summary={jump:{airtimeSeconds:first.jump.airtimeSeconds,peakMetres:first.jump.peakMetres,barrierClearSeconds:first.jump.barrierClearSeconds},
  doubleJump:{airtimeSeconds:first.doubleJump.airtimeSeconds,peakMetres:first.doubleJump.peakMetres},
  slide:{durationSeconds:first.slide.durationSeconds,slam:first.airSlide.slam,beamContacts:first.slide.beamContacts},
  lane:{alignedFrames:first.laneRight.alignedFrames,alignedSeconds:first.laneRight.alignedSeconds,twoLaneFrames:first.twoLane.alignedFrames,firstStepX:first.laneRight.firstStepX},
  collision:first.collisions.filter(c=>c.offset>0),landing:first.jump.landing,camera:{position90Seconds:report.camera.staticPosition90Seconds,look90Seconds:report.camera.staticLook90Seconds,lanePosition90Frames:report.camera.lanePosition90Frames,laneLook90Frames:report.camera.laneLook90Frames,meanErrorMetres:report.camera.movingPositionMeanErrorMetres}};
 report.ok=true;await context.close();
}catch(error){report.ok=false;report.errors.push(error.stack??String(error));process.exitCode=1;}
finally{await browser.close();fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({output,ok:report.ok,parameters:report.parameters,summary:report.summary,errors:report.errors},null,2));}
