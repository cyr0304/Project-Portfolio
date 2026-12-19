import * as T from './vendor/three.module.min.js';
import {createGame} from './engine.js';
const $=id=>document.getElementById(id),canvas=$('world');
let renderer;
try{renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});}catch(e){$('load-detail').textContent='当前浏览器无法启动 WebGL，请使用支持硬件加速的 Edge 或 Chrome。';throw e;}
renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.08;
const scene=new T.Scene();scene.background=new T.Color('#cbd8df');scene.fog=new T.FogExp2('#cbd8df',.0078);
const camera=new T.PerspectiveCamera(53,1,.1,350);
scene.add(new T.HemisphereLight('#e4efff','#747981',1.85));
const sun=new T.DirectionalLight('#ffd2a1',2.65);sun.position.set(-38,46,-65);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-35,right:35,top:45,bottom:-45,near:1,far:180});sun.shadow.bias=-.0005;sun.shadow.normalBias=.035;sun.shadow.intensity=.85;scene.add(sun);scene.add(sun.target);sun.target.position.set(0,0,-35);
const mats={};function mat(color,roughness=.85,metalness=0){const k=color+roughness+metalness;return mats[k]??=(new T.MeshStandardMaterial({color,roughness,metalness}));}
const boxGeo=new T.BoxGeometry(1,1,1),cylGeo=new T.CylinderGeometry(1,1,1,10);
function box(parent,w,h,d,color,x=0,y=0,z=0){const m=new T.Mesh(boxGeo,typeof color==='string'?mat(color):color);m.scale.set(w,h,d);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;}
function cyl(parent,r,h,color,x,y,z){const m=new T.Mesh(cylGeo,mat(color));m.scale.set(r,h,r);m.position.set(x,y,z);m.castShadow=true;parent.add(m);return m;}
function texture(draw,w=256,h=256){const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;return t;}
function sign(text,bg='#244535',fg='#fff6d3',w=3.5,h=.7){const tex=texture((c,W,H)=>{c.fillStyle=bg;c.fillRect(0,0,W,H);c.strokeStyle=fg;c.lineWidth=4;c.strokeRect(7,7,W-14,H-14);c.fillStyle=fg;c.font=`bold ${text.length>12?29:41}px Arial`;c.textAlign='center';c.textBaseline='middle';c.fillText(text,W/2,H/2);},512,96);const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:tex,side:T.DoubleSide}));return m;}
const facadeTextures=['#b3a28f','#bda88d','#8799a4','#b6b1a5','#798b99','#c4b29a'].map((base,i)=>texture((c,w,h)=>{c.fillStyle=base;c.fillRect(0,0,w,h);for(let row=0;row<8;row++)for(let col=0;col<4;col++){const x=col*64+13,y=row*32+6;c.fillStyle=(row+col+i)%7===0?'#d9ba83':(row+col+i)%3===0?'#5d7888':'#354c60';c.fillRect(x,y,36,19);c.fillStyle='#97acb7';c.fillRect(x+2,y+2,32,2);c.fillStyle=base;c.fillRect(x+17,y,2,19);c.fillStyle='#26374355';c.fillRect(x-2,y+19,40,2);}c.fillStyle='#ffffff20';for(let x=0;x<256;x+=64)c.fillRect(x,0,3,256);}));
// Manhattan's street canyon: warm stone, gridded facades, storefronts and fire escapes.
const roadTex=texture((c,w,h)=>{c.fillStyle='#515e6a';c.fillRect(0,0,w,h);let seed=8;for(let i=0;i<6500;i++){seed=(seed*16807)%2147483647;const x=seed%w;seed=(seed*16807)%2147483647;const y=seed%h;c.fillStyle=i%2?'#ffffff0b':'#00000013';c.fillRect(x,y,1,1);}});roadTex.wrapS=roadTex.wrapT=T.RepeatWrapping;roadTex.repeat.set(6,100);
// Broad, broken sun highlights use one small roughness texture; no reflection pass.
const roadRoughness=texture((c,w,h)=>{c.fillStyle='#c8c8c8';c.fillRect(0,0,w,h);const g=c.createLinearGradient(0,0,w,0);g.addColorStop(0,'#dddddd');g.addColorStop(.28,'#8e8e8e');g.addColorStop(.5,'#c8c8c8');g.addColorStop(.72,'#939393');g.addColorStop(1,'#dddddd');c.fillStyle=g;c.fillRect(0,0,w,h);for(let i=0;i<32;i++){c.fillStyle=i%2?'#aaaaaa':'#d0d0d0';c.fillRect((i*71)%w,(i*47)%h,30,2);}});roadRoughness.wrapS=roadRoughness.wrapT=T.RepeatWrapping;
const ground=new T.Mesh(new T.PlaneGeometry(240,700),mat('#929b9e'));ground.rotation.x=-Math.PI/2;ground.position.z=-240;ground.receiveShadow=true;scene.add(ground);
const road=new T.Mesh(new T.PlaneGeometry(11.5,650),new T.MeshStandardMaterial({map:roadTex,roughness:1}));road.rotation.x=-Math.PI/2;road.position.set(0,.018,-240);road.receiveShadow=true;
roadTex.repeat.set(1,.5);
const chunks=[],chunkLength=38;
function tree(parent,x,z){cyl(parent,.13,2.3,'#675844',x,1.15,z);const crown=new T.Mesh(new T.IcosahedronGeometry(1,1),mat('#667c4c'));crown.scale.set(1.2,1.7,1.2);crown.position.set(x,3.5,z);crown.castShadow=true;parent.add(crown);box(parent,1.7,.18,1.7,'#8c927e',x,.17,z);}
function lamp(parent,x,z){cyl(parent,.075,6.3,'#394b57',x,3.15,z);box(parent,1.5,.08,.1,'#394b57',x-Math.sign(x)*.65,6.25,z);const l=box(parent,.7,.12,.4,'#f0dfad',x-Math.sign(x)*1.15,6.18,z);l.material=lampMaterial;}
const lampMaterial=new T.MeshStandardMaterial({color:'#e5cfaa',emissive:'#ffd29a',emissiveIntensity:.28});
const signalGeometry=new T.SphereGeometry(.11,8,6),signalMaterials=['#66362d','#77613c','#75aa81'].map((color,i)=>new T.MeshStandardMaterial({color,emissive:i===2?'#70bb82':'#000000',emissiveIntensity:.35,roughness:.5}));
const grateMaterial=new T.MeshStandardMaterial({map:texture((c,w,h)=>{c.fillStyle='#35434b';c.fillRect(0,0,w,h);c.fillStyle='#192b36';for(let k=0;k<3;k++)c.fillRect(w*.15,h*(.18+k*.29),w*.7,h*.05);},128,128),roughness:.85});
for(let i=0;i<8;i++){
 const g=new T.Group();g.position.z=18-i*chunkLength;scene.add(g);chunks.push(g);
 for(const s of [-1,1]){
  // Pavement is generated continuously along the curved route.
  for(let j=0;j<2;j++){
   const idx=(i*3+j+(s===1?1:0))%6,h=22+((i*17+j*11+(s+1)*5)%36),w=9+(i+j)%3,z=-j*19-10;
   const fm=new T.MeshStandardMaterial({map:facadeTextures[idx],roughness:.9});const b=box(g,w,h,17,fm,s*(11+w/2),h/2,z);
   box(g,w+.5,.5,17.5,'#c9c4ad',b.position.x,h,z);box(g,w+.25,.35,17.3,'#c9c4ad',b.position.x,6,z);
   box(g,.15,5.2,15.7,'#3e534d',s*11,2.7,z);
   for(let k=0;k<5;k++)box(g,.2,4,.15,'#cabd98',s*10.85,2.2,z-6+k*3);
   const awning=box(g,2,.18,5,'#374f43',s*10.3,4.1,z+3);awning.rotation.z=s*.12;
   if(j===0){const sg=sign(i%2?'COFFEE & CO.':'HUDSON LAW','#273e34','#ead4aa',4.6,.6);sg.rotation.y=-s*Math.PI/2;sg.position.set(s*10.72,3.4,z+3);g.add(sg);}
   if(i%3===1){for(let k=0;k<5;k++){box(g,1.1,.12,4.5,'#46534a',s*10.6,8+k*3.8,z);for(const dz of [-2,2])box(g,.07,1.2,.07,'#46534a',s*10.05,8.55+k*3.8,z+dz);}}
  }
  lamp(g,s*6.7,-9);tree(g,s*8.1,-22);
  // Small curb furniture, shared geometry/materials; never enters a playable lane.
  const grate=box(g,.55,.025,1.3,grateMaterial,s*5.85,.13,-16);grate.castShadow=false;
  if(i%2===0){box(g,.7,.85,.55,'#314e66',s*7.5,.55,-28);box(g,.76,.12,.62,'#435c70',s*7.5,1.03,-28);}
  const hydrant=new T.Group();cyl(hydrant,.17,.65,'#aa4f3a',0,.4,0);cyl(hydrant,.22,.1,'#aa4f3a',0,.75,0);box(hydrant,.65,.17,.17,'#aa4f3a',0,.5,0);hydrant.position.set(s*6.5,0,-30);g.add(hydrant);
 }

 if(i%3===0){for(let k=0;k<9;k++)box(g,.65,.025,3.3,'#ddd7b9',-4+k,.05,-34);const post=new T.Group();cyl(post,.09,7,'#385143',0,3.5,0);const sg=sign('WALL ST  →');sg.position.set(-1.3,6.6,0);post.add(sg);const sg2=sign('BROADWAY','#344f40','#fff1c9',2.6,.55);sg2.position.set(0,5.9,0);sg2.rotation.y=Math.PI/2;post.add(sg2);post.position.set(6.3,0,-34);g.add(post);const light=box(g,.5,1.3,.4,'#31463b',5.5,5.5,-34);for(let k=0;k<3;k++){const m=new T.Mesh(signalGeometry,signalMaterials[k]);m.position.set(5.5,5.9-k*.35,-33.78);g.add(m);}}
}
// The runner is an articulated, original low-poly lawyer with suit, tie and briefcase.
const player=new T.Group();scene.add(player);player.position.set(0,0,3);
const body=new T.Group();player.add(body);
box(body,.83,.94,.42,'#233d49',0,1.52,0);box(body,.63,.25,.35,'#263b46',0,1,0);box(body,.23,.75,.025,'#f4eedc',0,1.55,-.223);box(body,.12,.55,.04,'#9a4c39',0,1.52,-.25);
const lapel1=box(body,.22,.63,.05,'#38505a',-.21,1.6,-.24);lapel1.rotation.z=-.22;const lapel2=box(body,.22,.63,.05,'#38505a',.21,1.6,-.24);lapel2.rotation.z=.22;
cyl(body,.12,.18,'#c29471',0,2.06,0);box(body,.47,.51,.43,'#dab08a',0,2.35,-.015);box(body,.5,.16,.46,'#3a3028',0,2.59,.005);box(body,.49,.28,.13,'#3a3028',0,2.42,.19);box(body,.09,.24,.4,'#3a3028',-.22,2.48,0);box(body,.09,.24,.4,'#3a3028',.22,2.48,0);
for(const x of [-.14,.14]){box(body,.17,.09,.035,'#263e3d',x,2.4,-.245);box(body,.1,.055,.012,'#8c9c8d',x,2.4,-.268);}box(body,.14,.025,.03,'#263e3d',0,2.41,-.255);
const limbs={};for(const s of [-1,1]){const arm=new T.Group();arm.position.set(s*.51,1.87,0);body.add(arm);box(arm,.25,.62,.27,'#263e49',0,-.25,0);const elbow=new T.Group();elbow.position.y=-.53;arm.add(elbow);box(elbow,.22,.46,.24,'#2c4651',0,-.18,0);box(elbow,.18,.11,.2,'#ede8d4',0,-.4,0);box(elbow,.19,.19,.21,'#dab08a',0,-.53,0);elbow.rotation.x=-.55;limbs['arm'+s]=arm;
 const leg=new T.Group();leg.position.set(s*.24,1.03,0);body.add(leg);box(leg,.29,.53,.31,'#253c46',0,-.25,0);const knee=new T.Group();knee.position.y=-.49;leg.add(knee);box(knee,.25,.48,.27,'#253c46',0,-.21,0);box(knee,.3,.16,.5,'#222d2d',0,-.45,-.09);limbs['leg'+s]=leg;limbs['knee'+s]=knee;
 if(s===1){const brief=new T.Group();brief.position.set(0,-.64,0);elbow.add(brief);box(brief,.64,.47,.18,'#684c32',.1,-.25,0);box(brief,.22,.08,.12,'#d0ac66',.1,0,0);box(brief,.07,.09,.03,'#c9a566',.1,-.18,-.105);}}
const shadowTexture=texture((c,w,h)=>{const g=c.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);g.addColorStop(0,'#152e2470');g.addColorStop(1,'#152e2400');c.fillStyle=g;c.fillRect(0,0,w,h);});
const shadow=new T.Mesh(new T.PlaneGeometry(2.5,2.5),new T.MeshBasicMaterial({map:shadowTexture,transparent:true,depthWrite:false}));shadow.rotation.x=-Math.PI/2;shadow.position.set(0,.06,3);scene.add(shadow);
const shieldMesh=new T.Mesh(new T.SphereGeometry(1.65,24,16),new T.MeshBasicMaterial({color:'#8df5e0',transparent:true,opacity:.12,wireframe:true,depthWrite:false}));shieldMesh.position.y=1.3;player.add(shieldMesh);shieldMesh.visible=false;
const boostRing=new T.Mesh(new T.TorusGeometry(1.1,.045,6,32),new T.MeshBasicMaterial({color:'#ffcf83',transparent:true,opacity:.8}));boostRing.rotation.x=Math.PI/2;boostRing.position.y=.2;player.add(boostRing);boostRing.visible=false;
const particleCount=100,positions=new Float32Array(particleCount*3),velocities=new Float32Array(particleCount*3),life=new Float32Array(particleCount);const pg=new T.BufferGeometry();pg.setAttribute('position',new T.BufferAttribute(positions,3));const particles=new T.Points(pg,new T.PointsMaterial({color:'#e8c69a',size:.10,transparent:true,opacity:.62,depthWrite:false}));particles.frustumCulled=false;scene.add(particles);
function burst(x,y,z){for(let i=0;i<particleCount;i++){if(life[i]>0)continue;life[i]=.5+Math.random()*.5;positions.set([x,y,z],i*3);velocities.set([(Math.random()-.5)*9,Math.random()*6,(Math.random()-.5)*9],i*3);if(i%20===19)break;}}
const paint={car:mat('#486b86',.34,.25),taxi:mat('#d9a343',.38,.18)},glass=mat('#3e6076',.23,.35);
const tailLight=new T.MeshStandardMaterial({color:'#8e2d23',emissive:'#e95130',emissiveIntensity:.48,roughness:.32}),headLight=new T.MeshStandardMaterial({color:'#e5d5b0',emissive:'#ffdc9d',emissiveIntensity:.65,roughness:.3});
function obstacle(type){const g=new T.Group();if(type==='car'||type==='taxi'){
 const col=paint[type];box(g,2.1,.65,4.1,col,0,.65,0);box(g,1.85,.65,2.1,col,0,1.23,-.15);box(g,1.69,.46,.045,glass,0,1.27, .92);box(g,1.69,.46,.045,glass,0,1.27,-1.22);box(g,1.7,.1,1.7,col,0,1.6,-.15);for(const x of [-1.04,1.04])for(const z of [-1.3,1.3]){const wheel=cyl(g,.36,.15,'#29332f',x,.39,z);wheel.rotation.z=Math.PI/2;}for(const x of [-.75,.75]){box(g,.35,.16,.05,tailLight,x,.75,2.075);box(g,.35,.16,.05,headLight,x,.75,-2.075);}box(g,.6,.16,.05,'#e8dcb5',0,.54,2.08);if(type==='taxi'){box(g,.65,.25,.4,'#f4cf78',0,1.8,0);const sg=sign('TAXI','#ead6a0','#333d32',.6,.2);sg.position.set(0,1.8,.21);g.add(sg);}
 }else if(type==='beam'){
 for(const x of [-1.15,1.15]){box(g,.14,3.2,.2,'#d6ac68',x,1.6,0);box(g,.65,.12,1,'#414f42',x,.06,0);}box(g,2.5,1.2,.33,'#e2a458',0,2.55,0);for(let x=-1;x<=1;x+=.4){const stripe=box(g,.2,1.25,.35,'#f5e4ba',x,2.55,.01);stripe.rotation.z=-.3;}const s=sign('↓  DUCK','#273f32','#f8db9d',1.5,.32);s.position.set(0,2.63,.2);g.add(s);
 }else if(type==='cone'){
 for(const x of [-.7,.7]){box(g,.65,.09,.65,'#3b473b',x,.06,0);const m=new T.Mesh(new T.ConeGeometry(.32,1.1,8),mat('#cb763e'));m.position.set(x,.62,0);g.add(m);cyl(g,.2,.18,'#f4deaf',x,.65,0);}box(g,1.7,.25,.15,'#d9914e',0,.86,0);
 }else{for(const x of [-.85,.85])box(g,.16,1.25,.65,'#566348',x,.65,0);box(g,2.25,.85,.38,'#dc9655',0,1.05,0);for(let x=-.9;x<=.9;x+=.45){const st=box(g,.19,.88,.4,'#f5dfb5',x,1.05,.01);st.rotation.z=-.35;}const s=sign('↑','#b76c35','#fff2cb',.48,.45);s.position.set(0,1.12,.215);g.add(s);}return g;}
const collectibleMaterials={document:new T.MeshStandardMaterial({color:'#ffe5a2',metalness:.3,roughness:.5,emissive:'#b47e2d',emissiveIntensity:.25}),shield:new T.MeshStandardMaterial({color:'#85e2ce',metalness:.3,emissive:'#44b99d',emissiveIntensity:.5}),boost:new T.MeshStandardMaterial({color:'#ffc06d',metalness:.2,emissive:'#df8c36',emissiveIntensity:.5}),magnet:new T.MeshStandardMaterial({color:'#dca5d2',metalness:.3,emissive:'#bb75ad',emissiveIntensity:.4})};
function collectible(type){const g=new T.Group();let mesh;if(type==='document'){mesh=box(g,.52,.65,.12,collectibleMaterials.document,0,0,0);for(let i=0;i<3;i++)box(g,.3,.035,.025,'#b99149',0,.13-i*.11,.074);}else{mesh=new T.Mesh(new T.OctahedronGeometry(.62),collectibleMaterials[type]);g.add(mesh);const ring=new T.Mesh(new T.TorusGeometry(.85,.04,6,24),collectibleMaterials[type]);g.add(ring);const s=sign(type==='shield'?'◈':type==='boost'?'ϟ':'∩','#244b3a','#fff1cb',.55,.5);s.position.z=.65;g.add(s);}return g;}

const game=createGame({T,scene,renderer,camera,canvas,box,cyl,mat,sign,chunks,roadTex,roadRoughness,sun,player,body,limbs,shadow,shieldMesh,boostRing,pg,positions,velocities,life,particleCount,obstacle,collectible});
if(new URLSearchParams(location.search).has('qa')||globalThis.runnerRecords?.qa)globalThis.__counselQA=game;
