export const LANES=[-3.2,0,3.2];
export const POWER_SECONDS={shield:12,boost:6,magnet:10,flight:9};
// Phase 1: 233 ms to align was sluggish; 24/s reaches 5 cm in 11 ticks.
export function smoothLane(current,target,dt){return target+(current-target)*Math.exp(-24*dt)}
export function hitObstacle(type,jump,sliding){if(type==='gap')return jump<.65;if(type==='barrier'||type==='cone')return jump<1.05;if(type==='beam')return !sliding&&jump<3.25;if(type==='bus')return jump<3.2;if(['car','taxi','oncoming','accident'].includes(type))return jump<2.1;if(type==='npc')return jump<2.2;return true}
export function makeRow(random=Math.random,difficulty=0){
 const safe=Math.floor(random()*3);const types=['barrier','car','beam','cone','taxi'];
 const lanes=[0,1,2].filter(l=>l!==safe);if(random()>.35+Math.min(difficulty,.45))lanes.pop();
 return {safe,obstacles:lanes.map(lane=>({lane,type:types[Math.floor(random()*types.length)]}))};
}
// Measured 1.2 m edge contacts were punishing. Keep central hits and narrow NPCs.
export function collisionOutcome(powers,type,jump,sliding,offset=0){const halfWidth=type==='npc'?.65:1.1;if(Math.abs(offset)>=halfWidth||!hitObstacle(type,jump,sliding))return 'clear';if(powers.boost>0)return 'smash';if(powers.shield>0)return 'shield';return 'crash'}

const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const smooth=t=>{t=clamp(t,0,1);return t*t*t*(t*(t*6-15)+10)};
export const ROUTE_LENGTH=760;
export function routeAt(s){
 const p=((s%ROUTE_LENGTH)+ROUTE_LENGTH)%ROUTE_LENGTH;
 const height=22*smooth((p-170)/65)*(1-smooth((p-445)/65));
 const center=22*Math.sin(s/90)+9*Math.sin(s/41);
 const derivative=22/90*Math.cos(s/90)+9/41*Math.cos(s/41);
 const aheadHeight=22*smooth((p+.05-170)/65)*(1-smooth((p+.05-445)/65));
 const zone=p<170?'street':p<235?'ramp':p<445?'sky':p<510?'descent':'rush';
 return {p,height,center,yaw:-Math.atan(derivative),slope:(aheadHeight-height)/.05,zone};
}
export function difficultyAt(seconds,hard=false){
 const level=Math.min(6,1+Math.floor(Math.max(0,seconds)/22)+(hard?2:0));
 return {level,speed:Math.min(23,16+(level-1)*1.4),spacing:Math.max(24,34-(level-1)*2),density:Math.min(.9,.15+level*.14)};
}
export function planWave(s,index,seconds,random=Math.random,hard=false){
 const d=difficultyAt(seconds,hard),route=routeAt(s);
 const safe=[1,0,1,2,1,2,0,1][index%8];
 let types=route.zone==='sky'?['barrier','beam','gap']:['barrier','car','beam','cone','taxi',...(d.level>=3?['bus']:[])];
 const count=random()<d.density?2:1;
 const other=[0,1,2].filter(l=>l!==safe);if(index%2)other.reverse();
 const obstacles=other.slice(0,count).map(lane=>({lane,type:types[Math.floor(random()*types.length)]}));
 if(route.zone==='sky'&&route.p>395&&route.p<442&&obstacles.length)obstacles[0].type='gap';
 let required=null;
 if(d.level>=3&&index%9===7&&route.zone!=='ramp'&&route.zone!=='descent'){
  required=index%2?'jump':'slide';const type=required==='jump'?'barrier':'beam';obstacles.length=0;for(let lane=0;lane<3;lane++)obstacles.push({lane,type});
 }
 // Ramps and the first seconds give room to learn, land, and read the next section.
 if(route.zone==='ramp'||route.zone==='descent'){obstacles.length=Math.min(obstacles.length,1);for(const o of obstacles)if(o.type==='gap')o.type='barrier';}
 return {safe,obstacles,required,spacing:required?Math.max(38,d.spacing):d.spacing,level:d.level};
}
export const MISSION_DEFS=[
 {key:'documents',target:15,label:'收集 15 份公文',reward:'300 分'},
 {key:'distance',target:250,label:'跑过 250 米',reward:'恢复一格生命 + 400 分'},
 {key:'rings',target:4,label:'穿过 4 个空中光环',reward:'磁铁 + 600 分'},
 {key:'dodges',target:25,label:'避开 25 个障碍',reward:'恢复一格生命 + 800 分'}
];
