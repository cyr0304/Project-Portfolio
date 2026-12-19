// Procedural original models: no downloaded character, vehicle, audio or texture assets.
import {TRAIN} from './urban-rules.mjs';
import {pointAt,placeOnRoute} from './route-view.js';
export function createUrbanView({T,box,cyl,mat,sign,obstacle}){
 const sphereGeo=new T.SphereGeometry(1,16,12);
 function ellipsoid(g,color,x,y,z,sx,sy,sz){const m=new T.Mesh(sphereGeo,mat(color));m.position.set(x,y,z);m.scale.set(sx,sy,sz);m.castShadow=true;g.add(m);return m;}
 function person(g){
  const torso=box(g,.55,.72,.35,'#b37954',0,1.22,0);ellipsoid(g,'#e3bda0',0,1.91,0,.25,.28,.24);ellipsoid(g,'#493a35',0,2.08,0,.27,.14,.25);
  const limbs=[];for(const side of [-1,1]){const leg=box(g,.2,.78,.24,'#33444c',side*.18,.48,0);const arm=box(g,.17,.65,.2,'#b37954',side*.38,1.23,0);limbs.push({leg,arm,side});}box(g,.8,.35,.4,'#cead76',.45,.95,0);return {torso,limbs};
 }
 function police(){
  const g=new T.Group(),body=new T.Group();g.add(body);
  ellipsoid(body,'#151e23',0,1.16,0,.72,.86,.48);ellipsoid(body,'#f4f0dc',0,1.15,.32,.56,.62,.24);
  const legs=[],arms=[];for(const side of [-1,1]){const leg=new T.Group();leg.position.set(side*.39,.55,0);body.add(leg);ellipsoid(leg,'#182024',0,-.2,.12,.29,.36,.33);legs.push(leg);const arm=new T.Group();arm.position.set(side*.63,1.65,0);body.add(arm);ellipsoid(arm,'#182024',side*.08,-.28,0,.25,.48,.27);arms.push(arm);}
  const head=new T.Group();head.position.y=2.1;body.add(head);
  ellipsoid(head,'#e7e3d5',0,0,0,.83,.7,.63);
  for(const side of [-1,1]){ellipsoid(head,'#172125',side*.66,.54,0,.25,.29,.19);ellipsoid(head,'#d5a99e',side*.66,.55,.15,.12,.16,.06);ellipsoid(head,'#edece0',side*.39,-.15,.49,.36,.32,.18);ellipsoid(head,'#3c4141',side*.29,.02,.56,.24,.28,.12);ellipsoid(head,'#162024',side*.29,.01,.64,.16,.2,.045);ellipsoid(head,'#ffffff',side*.25,.1,.685,.055,.065,.015);}
  ellipsoid(head,'#aa817b',0,-.19,.69,.11,.075,.06);
  for(const side of [-1,1])for(let i=0;i<3;i++){const whisker=box(head,.3,.018,.022,'#9c9a90',side*.54,-.23+i*.09,.66);whisker.rotation.z=side*(i-1)*.16;}
  const helmet=new T.Mesh(new T.SphereGeometry(.88,24,12,0,Math.PI*2,0,Math.PI*.43),mat('#9fbd55'));helmet.position.y=.12;helmet.castShadow=true;head.add(helmet);
  for(let i=0;i<10;i++){const a=i/10*Math.PI*2,points=[];for(let j=0;j<=14;j++){const t=.08+j/14*1.27;const r=.886;points.push(new T.Vector3(Math.sin(t)*Math.cos(a+.025*Math.sin(j)),.12+r*Math.cos(t),Math.sin(t)*Math.sin(a+.025*Math.sin(j))));}const curve=new T.CatmullRomCurve3(points),geo=new T.TubeGeometry(curve,18,.028,5,false);head.add(new T.Mesh(geo,mat('#315d39')));}
  const stem=cyl(head,.055,.25,'#4b763e',0,1.04,0);stem.rotation.z=-.32;
  // A blue band, gold badge and two tiny flashing lamps identify the pursuer as a cop.
  box(body,1.18,.18,.95,'#264d76',0,1.49,0);const badge=sign('★','#dcb86b','#344969',.33,.33);badge.position.set(.22,1.47,.51);body.add(badge);
  const lamps=[];for(const side of [-1,1]){const m=ellipsoid(head,side<0?'#ed706b':'#70d6f2',side*.21,.88,.27,.12,.1,.1);m.material=m.material.clone();m.material.emissive.set(side<0?'#ee5048':'#48bfea');lamps.push(m);}
  const shadow=new T.Mesh(new T.CircleGeometry(.8,20),new T.MeshBasicMaterial({color:'#132721',transparent:true,opacity:.22,depthWrite:false}));shadow.rotation.x=-Math.PI/2;shadow.position.y=.035;g.add(shadow);
  g.userData={body,legs,arms,lamps};return g;
 }
 function train(){
  const g=new T.Group();for(const center of [-6.65,6.65]){
   box(g,2.26,1.95,12.6,'#8caba9',0,1.31,center);box(g,2.27,.12,12.7,'#e2e1bd',0,TRAIN.height-.06,center);box(g,2.3,.24,12.6,'#2e6875',0,.8,center);
   for(const side of [-1,1])for(let i=0;i<7;i++)box(g,.025,.67,1.15,'#34515a',side*1.145,1.7,center-5.1+i*1.7);
   for(const side of [-1,1])for(const dz of [-4.5,4.5]){const wheel=cyl(g,.35,.18,'#24383a',side*1.02,.36,center+dz);wheel.rotation.z=Math.PI/2;}
   for(let i=0;i<5;i++)box(g,1.85,.03,.12,'#b3d8c4',0,TRAIN.height+.02,center-4+i*2);
  }
  const start=TRAIN.halfLength+TRAIN.rampLength,end=TRAIN.halfLength;
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute([-1.14,0,start,1.14,0,start,-1.14,TRAIN.height,end,1.14,TRAIN.height,end],3));geo.setIndex([0,2,1,1,2,3]);geo.computeVertexNormals();const ramp=new T.Mesh(geo,new T.MeshStandardMaterial({color:'#bcae70',side:T.DoubleSide}));ramp.userData.ramp=true;ramp.userData.vertices=geo.attributes.position.array.slice();ramp.receiveShadow=true;g.add(ramp);
  for(let i=1;i<=5;i++){const t=i/6;const bar=box(g,2.16,.035,.13,'#fff1af',0,t*TRAIN.height+.025,start-t*TRAIN.rampLength);bar.rotation.x=Math.atan(TRAIN.height/TRAIN.rampLength);}
  const label=sign('↑ ROOFTOP','#315f66','#fcf1c2',1.9,.4);label.position.set(0,1.18,start+.3);g.add(label);return g;
 }
 function asset(type){
  if(type==='train')return train();
  if(type==='oncoming'){const g=obstacle('car');g.rotation.y=Math.PI;const shell=new T.Group();shell.add(g);const lamps=[];for(const side of [-1,1]){const light=box(shell,.4,.2,.06,'#e9d5ad',side*.73,.78,2.12);light.material=light.material.clone();light.material.emissive.set('#ffd19a');light.material.emissiveIntensity=.65;lamps.push(light);}shell.userData.lamps=lamps;const warning=sign('!  ONCOMING','#a65336','#fff1c5',2,.42);warning.position.set(0,2.05,0);shell.add(warning);return shell;}
  if(type==='npc'){const g=new T.Group();g.userData.walker=person(g);const marker=sign('!','#ae6639','#fff0c4',.45,.45);marker.position.set(0,2.55,0);g.add(marker);return g;}
  if(type==='accident'){const g=new T.Group();for(const [z,a,col] of [[-2.6,.14,'car'],[2.2,-.13,'taxi']]){const car=obstacle(col);car.position.z=z;car.rotation.y=a;g.add(car);}for(const z of [-6.3,6.3]){const c=obstacle('cone');c.scale.setScalar(.8);c.position.z=z;g.add(c);}const label=sign('! ACCIDENT','#a65336','#fff0c4',2,.43);label.position.set(0,2.1,2);g.add(label);return g;}
  return null;
 }
 function placeTrain(g,e,origin){
  g.position.set(0,0,0);g.rotation.set(0,0,0);
  for(const m of g.children){if(m.userData.ramp){const source=m.userData.vertices,a=m.geometry.attributes.position.array;for(let i=0;i<source.length;i+=3){const p=pointAt(e.s-source[i+2],e.offset+source[i],origin,source[i+1]);a.set([p.x,p.y,p.z],i);}m.geometry.attributes.position.needsUpdate=true;m.geometry.computeVertexNormals();m.frustumCulled=false;continue;}
   m.userData.base??={position:m.position.clone(),rotation:m.rotation.clone()};const {position:v,rotation:r}=m.userData.base;const p=placeOnRoute(m,e.s-v.z,e.offset+v.x,origin,v.y);m.rotation.set(r.x,r.y+p.yaw,r.z);
  }
 }
 function animate(mesh,type,t){if(type==='npc'){for(const {leg,arm,side} of mesh.userData.walker.limbs){leg.rotation.x=Math.sin(t*9)*.3*side;arm.rotation.x=-Math.sin(t*9)*.4*side;}}if(type==='oncoming')for(const lamp of mesh.userData.lamps)lamp.material.emissiveIntensity=.65+.18*(.5+.5*Math.sin(t*3.2));}
 function animatePolice(g,t,active){const d=g.userData;d.body.position.y=Math.abs(Math.sin(t*9))*.065;for(let i=0;i<2;i++){d.legs[i].rotation.x=Math.sin(t*9+i*Math.PI)*(active?.5:.12);d.arms[i].rotation.x=-Math.sin(t*9+i*Math.PI)*(active?.6:.14);d.lamps[i].material.emissiveIntensity=(Math.sin(t*9+i*Math.PI)>0)?1.7:.1;}}
 return {asset,police,animate,animatePolice,placeTrain};
}
