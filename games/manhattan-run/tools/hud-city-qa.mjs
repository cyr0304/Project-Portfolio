import {createRequire} from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const out=path.resolve(process.env.CITY_QA_OUT||'artifacts/city-qa/phase3');
fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
const report={checks:[],errors:[]};
try{
 for(const [width,height] of [[320,568],[360,640],[390,844],[430,932],[768,1024],[1360,880]]){
  const context=await browser.newContext({viewport:{width,height},isMobile:width<761,hasTouch:width<761});
  await context.addInitScript(()=>{requestAnimationFrame=()=>0;});
  const page=await context.newPage();page.on('pageerror',e=>report.errors.push(e.message));
  await page.goto('http://127.0.0.1:4175/?qa=1');
  await page.waitForFunction(()=>globalThis.__counselQA&&document.getElementById('loading').hidden);
  for(const state of ['menu','chase','flight','roof','pause']){
   if(state==='chase'||state==='flight')await page.evaluate(flight=>{__counselQA.scenario({progress:flight?280:570,elapsed:40,powers:{shield:5,boost:5,magnet:5,...(flight?{flight:5}:{})},pursuit:{active:true,gap:6,left:10,next:100},entities:[]});__counselQA.step(.05);},state==='flight');
   if(state==='roof')await page.evaluate(()=>{__counselQA.scenario({progress:90,lane:2,entities:[{type:'train',lane:2,s:119}]});__counselQA.step(1.9);});
   if(state==='pause')await page.evaluate(()=>document.getElementById('pause').click());
   await page.evaluate(()=>document.getAnimations().forEach(animation=>{if(Number.isFinite(animation.effect.getComputedTiming().endTime))animation.finish();}));
   const layout=await page.evaluate(()=>{
    const visible=el=>el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden'&&Number(getComputedStyle(el).opacity)>0;
    const selectors=['header','#intro','.stat-distance','.hud-right','.route-hud','#powers','#pursuit-hud','#flight-guide','#roof-guide','#warning','#toast','.mission','#combo','#touch-controls','.bottom-bar','.modal'];
    const cards=selectors.flatMap(selector=>{const el=document.querySelector(selector);return visible(el)?[{selector,...el.getBoundingClientRect().toJSON()}]:[];});
    const outside=cards.filter(r=>r.left<-.5||r.right>innerWidth+.5||r.top<-.5||r.bottom>innerHeight+.5);
    const overlaps=[];
    for(let i=0;i<cards.length;i++)for(let j=i+1;j<cards.length;j++){
     const a=cards[i],b=cards[j];if(a.selector==='.modal'||b.selector==='.modal')continue;
     if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)overlaps.push([a.selector,b.selector]);
    }
    const clipped=[...document.querySelectorAll('.route-hud *,#pursuit-hud *,#flight-guide,.power,.hud-right,.route-select,.intro-controls')].filter(el=>visible(el)&&el.clientWidth>0&&el.scrollWidth>el.clientWidth+1).map(el=>el.id||el.className||el.tagName);
    return {width:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth,cards,outside,overlaps,clipped};
   });
   const ok=layout.scroll<=width&&layout.outside.length===0&&layout.overlaps.length===0&&layout.clipped.length===0;
   report.checks.push({name:`${width}x${height}-${state}`,ok,...layout});
   await page.screenshot({path:path.join(out,`hud-${width}-${state}.png`)});
  }
  await context.close();
 }
 report.ok=report.checks.every(x=>x.ok)&&report.errors.length===0;
}catch(e){report.ok=false;report.errors.push(e.stack||String(e));}
finally{await browser.close();fs.writeFileSync(path.join(out,'hud-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({ok:report.ok,checks:report.checks.length,failures:report.checks.filter(x=>!x.ok).map(({name,outside,overlaps,clipped})=>({name,outside,overlaps,clipped})),errors:report.errors},null,2));if(!report.ok)process.exitCode=1;}
