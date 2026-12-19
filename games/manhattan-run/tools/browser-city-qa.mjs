import {createRequire} from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const out=path.resolve('artifacts/city-qa/phase3');fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
const report={checks:{},errors:[]};
function check(name,ok,details){report.checks[name]={ok,details};if(!ok)throw Error(name+': '+JSON.stringify(details));}
// Test actual visible UI, including child text and intersections; document scrollWidth
// alone misses clipped elements inside #app and hidden controls after pause.
async function layoutOf(page,selectors){return page.evaluate(selectors=>{
 const boxes={},issues=[];
 for(const selector of selectors){const el=document.querySelector(selector);if(!el)throw Error('Missing '+selector);
  const r=el.getBoundingClientRect(),visible=r.width>0&&r.height>0&&getComputedStyle(el).visibility!=='hidden';
  boxes[selector]={visible,...r.toJSON()};if(!visible){issues.push(selector+' hidden');continue;}
  if(r.left<-.5||r.top<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5)issues.push(selector+' outside viewport');
  if(el.scrollWidth>el.clientWidth+1)issues.push(selector+' content overflow');
  const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let text;
  while((text=walker.nextNode())){if(!text.textContent.trim())continue;const range=document.createRange();range.selectNodeContents(text);
   for(const line of range.getClientRects())if(line.left<r.left-1||line.right>r.right+1)issues.push(selector+' text overflow: '+text.textContent);
  }
 }
 const entries=Object.entries(boxes).filter(([,r])=>r.visible);
 for(let a=0;a<entries.length;a++)for(let b=a+1;b<entries.length;b++){const [sa,ra]=entries[a],[sb,rb]=entries[b];
  if(Math.min(ra.right,rb.right)-Math.max(ra.left,rb.left)>1&&Math.min(ra.bottom,rb.bottom)-Math.max(ra.top,rb.top)>1)issues.push(sa+' overlaps '+sb);
 }
 return {viewport:{width:innerWidth,height:innerHeight},boxes,issues};
},selectors);}
try{
 const context=await browser.newContext({viewport:{width:1360,height:880},locale:'zh-CN'}),page=await context.newPage();
 page.on('pageerror',e=>report.errors.push(e.message));
 await page.goto('http://127.0.0.1:4175/?qa=1');await page.waitForFunction(()=>document.getElementById('loading').hidden&&globalThis.__counselQA);
 await page.screenshot({path:path.join(out,'01-menu.png')});
 await page.evaluate(()=>{__counselQA.scenario({progress:90,lane:2,entities:[{type:'train',lane:2,s:119}]});__counselQA.step(1.9);document.getElementById('pause').click();});
 const roof=await page.evaluate(()=>__counselQA.inspect());check('real-train-roof',roof.support&&roof.jump===2.5&&roof.health===3,roof.stats);
 await page.evaluate(()=>document.getElementById('modal-backdrop').hidden=true);await page.screenshot({path:path.join(out,'02-train-roof.png')});
 await page.evaluate(()=>{__counselQA.scenario({progress:570,lane:1,elapsed:40,pursuit:{next:0},entities:[{type:'oncoming',lane:0,s:620,velocity:-9},{type:'npc',lane:2,s:660,offset:7.2},{type:'accident',lane:1,s:730}]});__counselQA.step(.3);});
 const cop=await page.evaluate(()=>__counselQA.inspect());check('police-spawn',cop.pursuit.active&&cop.stats.chases===1,cop.pursuit);
 await page.waitForTimeout(300);await page.evaluate(()=>{document.getElementById('pause').click();document.getElementById('modal-backdrop').hidden=true;});await page.screenshot({path:path.join(out,'03-police-chase.png')});
 await page.evaluate(()=>{__counselQA.scenario({progress:550,lane:1,entities:[{type:'oncoming',lane:1,s:602,velocity:-9}]});__counselQA.step(2.7);});
 const hit=await page.evaluate(()=>__counselQA.inspect());check('moving-vehicle-contact',hit.stats.hitTypes.oncoming===1&&hit.health===2,hit.stats.hitTypes);
 await page.evaluate(()=>{__counselQA.scenario({progress:680,lane:0,elapsed:40,pursuit:{active:true,gap:14,left:12,next:100},entities:[]});__counselQA.step(12.1);});
 const escaped=await page.evaluate(()=>__counselQA.inspect());check('escape',escaped.stats.escapes===1&&!escaped.pursuit.active,escaped.pursuit);
 await page.evaluate(()=>{__counselQA.scenario({progress:550,lane:1,elapsed:40,pursuit:{active:true,gap:5,left:10,next:100},entities:[{type:'accident',lane:1,s:556}]});__counselQA.step(.1);});
 const caught=await page.evaluate(()=>__counselQA.inspect());check('caught-ends-run',caught.state==='over'&&caught.stats.caught===1,caught.stats);
 await context.close();
 const mobile=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,locale:'zh-CN'}),phone=await mobile.newPage();phone.on('pageerror',e=>report.errors.push(e.message));await phone.goto('http://127.0.0.1:4175/?qa=1');await phone.waitForFunction(()=>globalThis.__counselQA&&document.getElementById('loading').hidden);
 await phone.screenshot({path:path.join(out,'04-mobile-menu.png')});
 await phone.evaluate(()=>__counselQA.scenario({progress:560,lane:1,elapsed:40,pursuit:{next:0},entities:[{type:'oncoming',lane:0,s:630,velocity:-9}]}));
 const cdp=await mobile.newCDPSession(phone);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:180,y:490}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:250,y:490}]});
 const movingTouch=await phone.evaluate(()=>__counselQA.inspect().lane);check('touch-fires-before-release',movingTouch===2,movingTouch);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 const runningLayout=await layoutOf(phone,['header','.stat-distance','.hud-right','.route-hud','#pursuit-hud','.mission','#combo','#touch-controls']);
 check('running-portrait-layout',runningLayout.issues.length===0,runningLayout);
 const buttons=await phone.locator('#touch-controls button').evaluateAll(buttons=>buttons.map(b=>{const r=b.getBoundingClientRect();return {action:b.dataset.action,width:r.width,height:r.height};}));
 check('touch-targets',buttons.length===4&&buttons.every(b=>b.width>=48&&b.height>=48),buttons);
 await phone.waitForTimeout(240);await phone.screenshot({path:path.join(out,'06-mobile-running.png')});
 await phone.evaluate(()=>{__counselQA.step(.25);document.getElementById('pause').click();});const atPause=await phone.evaluate(()=>__counselQA.inspect());await phone.waitForTimeout(350);const afterPause=await phone.evaluate(()=>__counselQA.inspect());check('mobile-pause',atPause.progress===afterPause.progress&&atPause.pursuit.left===afterPause.pursuit.left,{before:atPause.progress,after:afterPause.progress});
 await phone.evaluate(()=>document.getElementById('modal-backdrop').hidden=true);await phone.screenshot({path:path.join(out,'05-mobile-chase.png')});
 const layout=await phone.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,hud:document.getElementById('pursuit-hud').getBoundingClientRect().toJSON(),controls:document.getElementById('touch-controls').getBoundingClientRect().toJSON()}));check('portrait-layout',layout.scroll<=layout.width&&layout.hud.right<=390,layout);
 await mobile.close();
 for(const [width,height] of [[320,568],[360,640],[390,844],[430,932],[820,1180],[1360,880]]){
  const ctx=await browser.newContext({viewport:{width,height},isMobile:width<=760,hasTouch:width<=760,deviceScaleFactor:width===390?3:1,locale:'zh-CN'});
  // Hold simulation for reproducible crowded-HUD screenshots; CSS animations still run.
  await ctx.addInitScript(()=>{window.requestAnimationFrame=()=>0;});
  const p=await ctx.newPage();p.on('pageerror',e=>report.errors.push(e.message));
  await p.goto('http://127.0.0.1:4175/?qa=1');await p.waitForFunction(()=>globalThis.__counselQA&&document.getElementById('loading').hidden);
  const menu=await layoutOf(p,['header','#intro','.bottom-bar']);
  const start=await p.locator('#start').boundingBox();
  check(`menu-${width}x${height}`,menu.issues.length===0&&start.y+start.height<=menu.boxes['#intro'].bottom,{...menu,start});
  await p.screenshot({path:path.join(out,`${width}x${height}-menu.png`)});
  await p.evaluate(()=>{
   // Deliberate UI stress fixture, before advancing physics: flying normally ends
   // pursuit, so simultaneous flight + pursuit is not a normal gameplay claim.
   __counselQA.scenario({progress:280,powers:{shield:8,boost:8,magnet:8,flight:8},pursuit:{active:true,gap:6,left:10,next:1000},entities:[]});__counselQA.step(0);
   // Stress numeric width independently of gameplay progression.
   document.getElementById('distance').textContent='999999';document.getElementById('coins').textContent='999999';document.getElementById('score').textContent='999999';
  });
  await p.waitForTimeout(240);
  const selectors=['header','.stat-distance','.hud-right','.route-hud','#powers','#pursuit-hud','#flight-guide','.mission','#combo'];
  if(width<=760)selectors.push('#touch-controls');
  const crowded=await layoutOf(p,selectors);check(`crowded-hud-${width}x${height}`,crowded.issues.length===0,crowded);
  await p.screenshot({path:path.join(out,`${width}x${height}-all-powers.png`)});
  await p.emulateMedia({reducedMotion:'reduce'});
  const motion=await p.evaluate(()=>({power:getComputedStyle(document.querySelector('.power.active')).animationName,guide:getComputedStyle(document.getElementById('pursuit-hud')).animationName,track:getComputedStyle(document.getElementById('route-progress')).transitionDuration}));
  check(`reduced-motion-${width}`,motion.power==='none'&&motion.guide==='none'&&motion.track==='0s',motion);
  await p.evaluate(()=>{__counselQA.scenario({progress:90,lane:2,entities:[{type:'train',lane:2,s:119}],pursuit:{active:true,gap:12,left:10,next:1000}});__counselQA.step(1.9);});
  const roofLayout=await layoutOf(p,['.route-hud','#pursuit-hud','#roof-guide','.mission',...(width<=760?['#touch-controls']:[])]);
  check(`roof-hud-${width}`,roofLayout.issues.length===0,roofLayout);
  await p.screenshot({path:path.join(out,`${width}x${height}-roof.png`)});
  await p.evaluate(()=>document.getElementById('home').click());
  const guidesHidden=await p.locator('#context-hud').isHidden();check(`menu-clears-guides-${width}`,guidesHidden,guidesHidden);
  await ctx.close();
 }
 report.ok=Object.values(report.checks).every(v=>v.ok)&&report.errors.length===0;
}catch(e){report.ok=false;report.errors.push(e.stack||String(e));}finally{await browser.close();fs.writeFileSync(path.join(out,'browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));if(!report.ok)process.exitCode=1;}
