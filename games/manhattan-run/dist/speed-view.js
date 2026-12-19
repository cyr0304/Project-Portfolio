import {pointAt} from './route-view.js';

// One pooled ribbon mesh. No screen-wide blur, render targets or extra lights.
export function createSpeedView({T,scene,positions,velocities,life,particleCount}){
 const reserved=Math.min(20,Math.floor(particleCount/5)),burstLimit=particleCount-reserved;
 const vertices=new Float32Array(2*6*6*3),colors=new Float32Array(vertices.length);
 const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.BufferAttribute(vertices,3).setUsage(T.DynamicDrawUsage));geometry.setAttribute('color',new T.BufferAttribute(colors,3).setUsage(T.DynamicDrawUsage));
 const material=new T.MeshBasicMaterial({color:'#b4c8d6',vertexColors:true,transparent:true,opacity:0,depthWrite:false,side:T.DoubleSide});
 const trail=new T.Mesh(geometry,material);trail.frustumCulled=false;trail.visible=false;scene.add(trail);
 let amount=0,emission=0;
 // Fade both ends in vertex color so the short wake has no hard cut at the shoe.
 function ribbon(origin,x){let at=0;for(const side of [-1,1])for(let i=0;i<6;i++){
  const near=origin-.7-i*.65,far=near-.65;
  for(const [s,edge] of [[near,-1],[near,1],[far,-1],[near,1],[far,1],[far,-1]]){
   const p=pointAt(s,x+side*.32+edge*.055,origin,.095);vertices.set([p.x,p.y,p.z],at);
   const fade=Math.max(0,1-Math.abs((origin-s-2.65)/2.5));colors.set([fade,fade,fade],at);at+=3;
  }
 }geometry.attributes.position.needsUpdate=true;geometry.attributes.color.needsUpdate=true;}
 function reset(){amount=0;emission=0;trail.visible=false;material.opacity=0;for(let i=burstLimit;i<particleCount;i++)life[i]=0;}
 function update(dt,{running,speed,progress,x,grounded,safeGround}){
  amount=T.MathUtils.damp(amount,running?T.MathUtils.clamp((speed-20)/12,0,1):0,5,dt);
  trail.visible=running&&grounded&&safeGround&&amount>.04;material.opacity=.12*amount;
  if(trail.visible)ribbon(progress,x);
  if(!running)return;
  // Only use the final 20 slots; pickups and landing bursts keep their own pool.
  emission=Math.min(emission+dt*amount*28,2);
  while(emission>=1){emission--;for(let i=burstLimit;i<particleCount;i++)if(life[i]<=0){
   const p=pointAt(progress+3+Math.random()*22,(Math.random()<.5?-1:1)*(4.6+Math.random()*1.5),progress,.5+Math.random()*2.8);
   life[i]=.22+Math.random()*.16;positions.set([p.x,p.y,p.z],i*3);velocities.set([0,.15,speed*.9],i*3);break;
  }}
 }
 return {burstLimit,reset,update,get amount(){return amount;},inspect(){return {speedAmount:amount,speedParticles:life.subarray(burstLimit).reduce((n,v)=>n+(v>0?1:0),0),trailOpacity:material.opacity,trailVisible:trail.visible};}};
}
