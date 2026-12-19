import * as T from './vendor/three.module.min.js';
import {routeAt} from './rules.mjs';
// All visible track, props, hazards and pickups use the same world-distance curve.
export function pointAt(s,offset,origin,lift=0){const p=routeAt(s),o=routeAt(origin);return {x:p.center-o.center+offset*Math.cos(p.yaw),y:p.height+lift,z:3-(s-origin)-offset*Math.sin(p.yaw),yaw:p.yaw,slope:p.slope};}
export function placeOnRoute(mesh,s,offset,origin,lift=0){const p=pointAt(s,offset,origin,lift);mesh.position.set(p.x,p.y,p.z);mesh.rotation.y=p.yaw;return p;}
export function createRouteView(scene,chunks,roadTexture,roadRoughness=null){
 const N=150,step=2.4,start=-24;
 function strip(left,right,elevated,road=false){
  const p=new Float32Array((N+1)*6),col=new Float32Array((N+1)*6),uv=new Float32Array((N+1)*4),indices=[];
  for(let i=0;i<=N;i++){uv.set([0,i*.7,1,i*.7],i*4);if(i<N){const a=i*2;indices.push(a,a+1,a+2,a+1,a+3,a+2);}}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(p,3));g.setAttribute('color',new T.BufferAttribute(col,3));g.setAttribute('uv',new T.BufferAttribute(uv,2));g.setIndex(new T.BufferAttribute(new Uint16Array(indices),1));
  const mesh=new T.Mesh(g,new T.MeshStandardMaterial({color:'#ffffff',vertexColors:true,roughness:road?.76:.92,metalness:road?.08:0,roughnessMap:road?roadRoughness:null,map:road?roadTexture:null,side:T.DoubleSide}));mesh.receiveShadow=true;mesh.frustumCulled=false;scene.add(mesh);return {mesh,p,col,g,left,right,elevated,road};
 }
 const strips=[strip(-5.6,5.6,false,true),strip(-10.8,-5.7,false),strip(5.7,10.8,false),...[-1,0,1].map(l=>strip(l*3.2-1.59,l*3.2+1.59,true,true))];
 const railsGeo=new T.BufferGeometry(),railPositions=new Float32Array(N*12);railsGeo.setAttribute('position',new T.BufferAttribute(railPositions,3));const rails=new T.LineSegments(railsGeo,new T.LineBasicMaterial({color:'#a2f4e2',transparent:true,opacity:.88}));rails.frustumCulled=false;scene.add(rails);
 const dashGroup=new T.Group();scene.add(dashGroup);const dashes=[];const dashG=new T.BoxGeometry(.065,.03,3.3),dashMat=new T.MeshStandardMaterial({color:'#f3dfae',emissive:'#a79d68',emissiveIntensity:.2});
 for(let i=0;i<43;i++)for(const offset of [-1.6,1.6]){const m=new T.Mesh(dashG,dashMat);dashGroup.add(m);dashes.push({m,offset,index:i});}
 const pillars=[];const pillarG=new T.BoxGeometry(.55,1,.55),pillarMat=new T.MeshStandardMaterial({color:'#547875',metalness:.4,roughness:.7});
 for(let i=0;i<15;i++)for(const offset of [-4.7,4.7]){const m=new T.Mesh(pillarG,pillarMat);scene.add(m);pillars.push({m,index:i,offset});}
 for(const chunk of chunks){chunk.userData.props=chunk.children.map(m=>({m,position:m.position.clone(),rotation:m.rotation.clone()}));}
 const colorGround=new T.Color('#ffffff'),colorSide=new T.Color('#b3afa5'),colorSky=new T.Color('#9eb9ca');
 function update(origin,holes=[]){
  const begin=Math.floor(origin/step)*step+start;
  for(const q of strips){const ix=q.g.index.array;for(let i=0;i<=N;i++){
   const s=begin+i*step,r=routeAt(s);let c=q.elevated&&r.height>1?colorSky:q.road?colorGround:colorSide;
   for(let side=0;side<2;side++){const off=side?q.right:q.left,p=pointAt(s,off,origin);q.p.set([p.x,q.elevated?p.y+.065:(q.road ? .015 : .11),p.z],i*6+side*3);q.col.set([c.r,c.g,c.b],i*6+side*3);}
   if(i<N){const lane=Math.round(((q.left+q.right)/2)/3.2)+1;
    const gap=q.elevated&&holes.some(h=>h.lane===lane&&Math.abs(h.s-(s+step/2))<3.2);
    const a=i*2;ix.set(gap?[a,a,a,a,a,a]:[a,a+1,a+2,a+1,a+3,a+2],i*6);}
  }q.g.index.needsUpdate=true;q.g.attributes.position.needsUpdate=true;q.g.attributes.color.needsUpdate=true;q.g.computeVertexNormals();}
  let at=0;for(let i=0;i<N;i++){const a=begin+i*step,b=a+step;for(const off of [-5.03,5.03]){const p=pointAt(a,off,origin,.95),q=pointAt(b,off,origin,.95);const visible=routeAt(a).height>1.2;railPositions.set([p.x,visible?p.y:-100,p.z,q.x,visible?q.y:-100,q.z],at);at+=6;}}railsGeo.attributes.position.needsUpdate=true;
  const markerStart=Math.floor(origin/7.6)*7.6-22.8;for(const {m,offset,index} of dashes){placeOnRoute(m,markerStart+index*7.6,offset,origin,.1);m.rotation.x=Math.atan(routeAt(markerStart+index*7.6).slope);}
  const pillarStart=Math.floor(origin/24)*24-24;for(const {m,index,offset} of pillars){const s=pillarStart+index*24,h=routeAt(s).height;m.visible=h>1;if(h>1){const p=pointAt(s,offset,origin);m.position.set(p.x,h/2,p.z);m.scale.y=h;m.rotation.y=p.yaw;}}
  const chunkStart=Math.floor(origin/38)*38-38;for(let i=0;i<chunks.length;i++){const c=chunks[i];c.position.set(0,0,0);const base=chunkStart+i*38;
   for(const prop of c.userData.props){const {m,position:v,rotation:r}=prop;const p=pointAt(base-v.z,v.x,origin);m.position.set(p.x,v.y,p.z);m.rotation.set(r.x,r.y+p.yaw,r.z);}}
 }
 return {update};
}
