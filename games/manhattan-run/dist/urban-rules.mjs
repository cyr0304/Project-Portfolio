// Original street encounter rules; distances are metres along the shared curved route.
export const TRAIN={height:2.5,halfLength:13,rampLength:11,halfWidth:1.14};
export const MAX_RUN_SPEED=23*1.45;
export const SHIELD_SPACING=1100; // More than 30 seconds even at maximum boosted speed.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function seededRandom(seed){let n=seed>>>0;return ()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};}
export function streetEncounters(cycle,random=Math.random){
 const base=cycle*760,outer=()=>random()<.5?0:2,lane=()=>Math.floor(random()*3);
 return [
  {type:'train',lane:outer(),s:base+119,from:base+70,to:base+163},
  {type:'oncoming',lane:lane(),s:base+602,from:base+518,to:base+623,velocity:-9},
  {type:'npc',lane:outer(),s:base+660,from:base+624,to:base+689},
  {type:'accident',lane:lane(),s:base+730,from:base+690,to:base+759}
 ];
}
export function isReserved(s,encounters){return encounters.some(e=>s>=e.from&&s<=e.to);}
export function chooseStreetPower(s,lastShield,random=Math.random){
 if(s-lastShield>=SHIELD_SPACING&&(random()<.18||s-lastShield>1600))return 'shield';
 return random()<.5?'boost':'magnet';
}
export function sweptOverlap(a0,a1,b0,b1,halfExtent){
 const d0=a0-b0,d1=a1-b1;
 return Math.min(d0,d1)<=halfExtent&&Math.max(d0,d1)>=-halfExtent;
}
export function sweptContact(a0,a1,b0,b1,halfExtent){
 const d0=a0-b0,d1=a1-b1;if(!sweptOverlap(a0,a1,b0,b1,halfExtent))return null;
 if(Math.abs(d0)<=halfExtent)return 0;
 return clamp(((d0>0?halfExtent:-halfExtent)-d0)/(d1-d0),0,1);
}
export function trainSurface(s,x,train){
 if(Math.abs(x-([-3.2,0,3.2][train.lane]))>TRAIN.halfWidth+.12)return null;
 const rear=train.s-TRAIN.halfLength,front=train.s+TRAIN.halfLength;
 if(s<rear-TRAIN.rampLength||s>front+.35)return null;
 return s<rear?clamp((s-(rear-TRAIN.rampLength))/TRAIN.rampLength,0,1)*TRAIN.height:TRAIN.height;
}
export function landOnSurface(previousFeet,feet,velocity,surface,previousSurface){
 if(surface==null||velocity>0)return false;
 return previousFeet>=((previousSurface??surface)-.12)&&feet<=surface+.08;
}
export function createPursuit(random=Math.random){return {active:false,gap:14,left:0,next:35+random()*20,starts:0,escapes:0,catches:0};}
export function stepPursuit(p,dt,elapsed,canStart,flying,random=Math.random){
 if(!p.active){if(elapsed>=p.next&&canStart){p.active=true;p.gap=14;p.left=12;p.starts++;return 'start';}return null;}
 p.left-=dt;p.gap=Math.min(19,p.gap+dt*.45);
 if(flying||p.left<=0){p.active=false;p.next=elapsed+35+random()*20;p.escapes++;return 'escape';}
 return null;
}
export function stumblePursuit(p){if(!p.active)return false;p.gap-=9;p.left=Math.max(p.left,5);if(p.gap<=1){p.active=false;p.catches++;return true;}return false;}

// Conservative spatial envelopes include moving-car travel and the whole NPC crossing.
// A path must have enough distance for a human reaction plus a complete two-lane change.
export function validateEncounters(events,speed=MAX_RUN_SPEED){
 const base=Math.floor((events[0]?.s??0)/760)*760,slices=[];
 for(let d=0;d<=760;d+=2){const s=base+d;slices.push(new Set(events.filter(e=>s>=e.from&&s<=e.to).map(e=>e.lane)));}
 const changeSteps=Math.ceil(speed*.3/2),reactionSteps=Math.ceil(speed*.6/2);
 for(let start=0;start<3;start++){
  const reachable=Array.from({length:slices.length},()=>[false,false,false]);reachable[0][start]=true;
  for(let i=0;i<slices.length-1;i++)for(let lane=0;lane<3;lane++){
   if(!reachable[i][lane]||slices[i].has(lane))continue;
   if(!slices[i+1].has(lane))reachable[i+1][lane]=true;
   for(const next of [lane-1,lane+1]){const end=i+changeSteps;if(next<0||next>2||end>=slices.length||i<reactionSteps)continue;
    let clear=true;for(let k=i;k<=end;k++)if(slices[k].has(lane)||slices[k].has(next)){clear=false;break;}
    if(clear)reachable[end][next]=true;
   }
  }
  if(!reachable.at(-1).some(Boolean))return false;
 }
 const minGap=speed*1.5;
 const ground=events.filter(e=>e.type!=='train');
 return ground.every((e,i)=>i===0||e.s-ground[i-1].s>=minGap);
}
