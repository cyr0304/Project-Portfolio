import {chromium} from './qa-runtime.mjs';
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
const browser=await chromium.launch({channel:'msedge',headless:true});const results=[];
try{
  for(const [width,height] of [[1440,900],[390,844],[844,390],[320,568]]){
    const page=await browser.newPage({viewport:{width,height}});const errors=[];const hosts=new Set();page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>hosts.add(new URL(r.url()).hostname));
    await page.goto('http://127.0.0.1:4187');await page.waitForFunction(()=>document.querySelector('#loading').classList.contains('done'));await page.waitForTimeout(550);
    const layout=await page.evaluate(()=>{const box=id=>{const r=document.getElementById(id).getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom};};return {start:box('start'),home:box('home'),footer:box('home-footer'),scrollWidth:document.documentElement.scrollWidth,qaControls:!!window.__suika};});
    assert.ok(layout.start.left>=0&&layout.start.right<=width&&layout.start.bottom<=height);assert.ok(layout.home.bottom<=layout.footer.top+4,`Home/footer overlap ${width}x${height}`);assert.equal(layout.scrollWidth,width);assert.equal(layout.qaControls,false);assert.deepEqual(errors,[]);assert.deepEqual([...hosts],['127.0.0.1']);
    await page.screenshot({path:`artifacts/layout-${width}x${height}.png`});
    await page.click('#start');await page.keyboard.press('Space');await page.waitForSelector('#pause-modal:not(.hidden)');await page.click('#resume');await page.waitForTimeout(1100);await page.screenshot({path:`artifacts/play-${width}x${height}.png`});
    results.push({width,height,layout,errors,networkHosts:[...hosts]});await page.close();
  }
  await writeFile('artifacts/layout-report.json',JSON.stringify(results,null,2));console.log(JSON.stringify({passed:results.length,viewports:results.map(r=>`${r.width}x${r.height}`),externalRequests:0,normalPageQAControls:false}));
}finally{await browser.close();}
