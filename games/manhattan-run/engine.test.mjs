import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from './dist/vendor/three.module.min.js';
import {createGame} from './dist/engine.js';
import {createRouteView} from './dist/route-view.js';

function harness(recordAPI=null){
 globalThis.runnerRecords=recordAPI;
 const nodes=new Map(),listeners=new Map();
 function node(id){if(nodes.has(id))return nodes.get(id);const set=new Set();const el={id,hidden:false,textContent:'',innerHTML:'',style:{},dataset:{},classList:{add:c=>set.add(c),remove:c=>set.delete(c),toggle(c,on){on?set.add(c):set.delete(c)},contains:c=>set.has(c)},setAttribute(){},focus(){},querySelector(){return {style:{}}},addEventListener(){},click(){this.onclick?.()}};nodes.set(id,el);return el;}
 const modes=['street','sky','rush'].map(mode=>Object.assign(node('mode-'+mode),{dataset:{mode}}));
 globalThis.document={getElementById:node,body:node('body'),querySelectorAll:selector=>selector==='[data-mode]'?modes:[],addEventListener(){},hidden:false};
 globalThis.innerWidth=1280;globalThis.innerHeight=800;globalThis.addEventListener=(type,fn)=>listeners.set(type,fn);globalThis.localStorage={getItem(){return null},setItem(){}};
 let frames=[];globalThis.requestAnimationFrame=fn=>{frames.push(fn);};
 const scene=new T.Scene(),player=new T.Group(),body=new T.Group();player.add(body);const limbs={};for(const name of ['arm-1','arm1','leg-1','leg1','knee-1','knee1'])limbs[name]=new T.Group();
 const mesh=()=>new T.Mesh(new T.BoxGeometry(1,1,1),new T.MeshStandardMaterial());
 const pg=new T.BufferGeometry();pg.setAttribute('position',new T.BufferAttribute(new Float32Array(300),3));
 const box=(parent,w,h,d,color,x=0,y=0,z=0)=>{const m=mesh();m.position.set(x,y,z);m.scale.set(w,h,d);parent.add(m);return m;};
 const ctx={T,scene,renderer:{setSize(){},render(){}},camera:new T.PerspectiveCamera(55,1,.1,350),canvas:node('world'),box,cyl:(p,r,h,c,x,y,z)=>box(p,r,h,r,c,x,y,z),mat:()=>new T.MeshStandardMaterial(),sign:()=>new T.Group(),chunks:[],roadTex:null,player,body,limbs,shadow:mesh(),shieldMesh:mesh(),boostRing:mesh(),pg,positions:pg.attributes.position.array,velocities:new Float32Array(300),life:new Float32Array(100),particleCount:100,obstacle:()=>new T.Group(),collectible:()=>new T.Group()};
 const game=createGame(ctx);let now=performance.now();
 return {node,ctx,game,mode:m=>node('mode-'+m).click(),unload(){listeners.get('beforeunload')?.();},advance(seconds){const steps=Math.ceil(seconds*60);for(let i=0;i<steps;i++){now+=1000/60;const pending=frames;frames=[];for(const fn of pending)fn(now);}},key(key){listeners.get('keydown')({key,repeat:false,preventDefault(){}})}};
}
test('sky route launches, responds to altitude input, freezes on pause, resumes and lands',()=>{
 const h=harness();h.mode('sky');h.node('start').click();h.advance(4.8);
 assert.ok(h.node('flight-status').classList.contains('active'),'launch pad must activate flight');
 h.key('ArrowUp');h.advance(.1);assert.equal(h.node('altitude').textContent,'高空');
 h.key('ArrowDown');h.key('ArrowDown');h.advance(.1);assert.equal(h.node('altitude').textContent,'低空');
 h.key('p');const before=h.node('distance').textContent,flight=h.node('flight-time').textContent;h.advance(3);assert.equal(h.node('distance').textContent,before);assert.equal(h.node('flight-time').textContent,flight);
 h.node('modal-primary').click();h.advance(1);assert.equal(h.node('distance').textContent,before,'resume countdown must not advance game');
 h.advance(13);assert.ok(!h.node('flight-status').classList.contains('active'));assert.ok(h.ctx.player.position.y<23,'flight should return the runner to the elevated track');assert.ok(Number(h.node('distance').textContent)>150);
});
test('route streaming reuses GPU index buffers and cuts real lane holes',()=>{
 const scene=new T.Scene(),route=createRouteView(scene,[],null);const surfaces=scene.children.filter(m=>m.isMesh&&m.geometry.attributes.color);assert.equal(surfaces.length,6);const initial=surfaces.map(m=>m.geometry.index);
 for(let i=0;i<200;i++)route.update(220+i*.6,[{s:280,lane:1}]);
 surfaces.forEach((m,i)=>assert.equal(m.geometry.index,initial[i]));
 route.update(270,[{s:280,lane:1}]);const index=surfaces[4].geometry.index.array;let empty=0;for(let i=0;i<index.length;i+=6)if(index[i]===index[i+1]&&index[i]===index[i+2])empty++;assert.ok(empty>0,'sky gap must remove road triangles');
});
test('real gameplay emits durable checkpoints, flight statistics, pauses and a final summary',async()=>{
 const packets=[],record=packet=>{packets.push(packet);return {enabled:true};};const h=harness({record:async p=>record(p),finishSync:record,status:async()=>({enabled:true}),onChanged(){},onCommand(){}});
 h.mode('sky');h.node('start').click();h.advance(9);h.key('p');h.advance(1);h.node('modal-primary').click();h.advance(6);await new Promise(resolve=>setImmediate(resolve));
 assert.ok(packets.some(p=>p.type==='begin'));assert.ok(packets.some(p=>p.type==='checkpoint'));assert.ok(packets.some(p=>p.type==='launch'));assert.ok(packets.some(p=>p.type==='pause'));assert.ok(packets.some(p=>p.type==='resume'));h.unload();const final=packets.at(-1);assert.equal(final.type,'finish');assert.equal(final.details.reason,'closed');assert.ok(final.snapshot.counters.flightSeconds>6);assert.equal(final.snapshot.powerUps.flight,1);assert.ok(final.snapshot.distance>100);assert.equal(final.snapshot.counters.pauses,1);assert.equal(h.node('records').dataset.recording,'on');globalThis.runnerRecords=null;
});

test('runner climbs a real train ramp, jumps from its roof, and falls after changing lane',()=>{
 const h=harness();h.game.scenario({progress:90,lane:2,entities:[{type:'train',lane:2,s:119}]});h.game.step(1.9);let s=h.game.inspect();assert.ok(s.support);assert.equal(s.jump,2.5);assert.equal(s.health,3);assert.ok(s.stats.trainSeconds>1);assert.equal(s.stats.trainBoardings,1);
 h.game.action('jump');h.game.step(.18);s=h.game.inspect();assert.ok(s.jump>3.3);assert.equal(s.support,false);h.game.action('left');h.game.step(1.5);s=h.game.inspect();assert.equal(s.jump,0);assert.equal(s.support,false);assert.equal(s.health,3);
});
test('descending double-jump can land on the roof, but running into the train body hurts',()=>{
 const h=harness();h.game.scenario({progress:115,lane:0,jump:2.7,vy:-3,entities:[{type:'train',lane:0,s:119}]});h.game.step(.12);assert.equal(h.game.inspect().support,true);assert.equal(h.game.inspect().health,3);
 h.game.scenario({progress:110,lane:0,entities:[{type:'train',lane:0,s:119}]});h.game.step(.04);assert.equal(h.game.inspect().health,2);assert.equal(h.game.inspect().support,false);
});
test('oncoming cars really advance and hit, NPCs cross, accidents and pursuit pause completely',()=>{
 const h=harness();h.game.scenario({progress:550,lane:1,entities:[{type:'oncoming',lane:1,s:602,velocity:-9}]});h.game.step(.4);let s=h.game.inspect();assert.ok(s.entities[0].s<599);h.game.step(2);assert.equal(h.game.inspect().health,2);assert.equal(h.game.inspect().stats.hitTypes.oncoming,1);
 h.game.scenario({progress:625,lane:1,elapsed:40,pursuit:{next:0},entities:[{type:'npc',lane:0,s:660,offset:-7.2},{type:'accident',lane:2,s:730}]});h.game.step(.5);s=h.game.inspect();assert.ok(s.pursuit.active);assert.ok(s.entities.find(e=>e.type==='npc').offset>-7.2);assert.equal(s.stats.npcEvents,1);h.key('p');const before=h.game.inspect();h.advance(2);const after=h.game.inspect();assert.equal(after.progress,before.progress);assert.equal(after.pursuit.left,before.pursuit.left);assert.deepEqual(after.entities,before.entities);
});
