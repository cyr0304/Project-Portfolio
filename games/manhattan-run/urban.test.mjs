import test from 'node:test';
import assert from 'node:assert/strict';
import {TRAIN,MAX_RUN_SPEED,SHIELD_SPACING,seededRandom,streetEncounters,validateEncounters,isReserved,chooseStreetPower,sweptContact,sweptOverlap,trainSurface,landOnSurface,createPursuit,stepPursuit,stumblePursuit} from './dist/urban-rules.mjs';

test('1000 seeded street layouts remain traversable from every lane at boosted top speed',()=>{
 for(let seed=1;seed<=1000;seed++){const events=streetEncounters(seed%4,seededRandom(seed));assert.ok(validateEncounters(events,MAX_RUN_SPEED),'seed '+seed);assert.equal(events.length,4);for(const e of events)assert.ok(isReserved(e.s,events));}
 const impossible=[0,1,2].map(lane=>({lane,s:100,from:70,to:140,type:'accident'}));assert.equal(validateEncounters(impossible),false);
});
test('shield distance cooldown survives maximum-speed boosts and cannot be bypassed by RNG',()=>{
 assert.ok(SHIELD_SPACING/MAX_RUN_SPEED>30);assert.notEqual(chooseStreetPower(1099,0,()=>0),'shield');assert.equal(chooseStreetPower(1100,0,()=>0),'shield');assert.notEqual(chooseStreetPower(1400,1100,()=>0),'shield');
});
test('fast oncoming traffic is caught even if it crosses the runner in one step',()=>{
 assert.equal(sweptOverlap(0,10,15,-5,2.6),true);const t=sweptContact(0,10,15,-5,2.6);assert.ok(t>0&&t<1);assert.equal(sweptContact(0,1,20,19,2.6),null);assert.equal(sweptContact(0,1,1,0,2.6),0);
});
test('train ramp, roof, side drop and descending landings use actual support heights',()=>{
 const e={s:119,lane:2};assert.equal(trainSurface(90,3.2,e),null);assert.equal(trainSurface(95,3.2,e),0);assert.equal(trainSurface(100.5,3.2,e),TRAIN.height/2);assert.equal(trainSurface(119,3.2,e),TRAIN.height);assert.equal(trainSurface(119,0,e),null);assert.equal(trainSurface(133,3.2,e),null);
 assert.equal(landOnSurface(2.8,2.4,-2,2.5,2.5),true);assert.equal(landOnSurface(0,0,0,2.5,2.5),false);assert.equal(landOnSurface(2.4,2.7,5,2.5,2.5),false);
});
test('police start only in a readable street section, escape on clean play, and catch repeated stumbles',()=>{
 const p=createPursuit(()=>0);assert.equal(stepPursuit(p,1,40,false,false,()=>0),null);assert.equal(stepPursuit(p,0,40,true,false,()=>0),'start');assert.equal(p.starts,1);assert.equal(stumblePursuit(p),false);assert.equal(stumblePursuit(p),true);assert.equal(p.catches,1);
 const q=createPursuit(()=>0);stepPursuit(q,0,35,true,false,()=>0);assert.equal(stepPursuit(q,12,47,true,false,()=>0),'escape');assert.equal(q.escapes,1);assert.ok(q.next>=82);
 const r=createPursuit(()=>0);stepPursuit(r,0,35,true,false,()=>0);assert.equal(stepPursuit(r,.1,36,false,true,()=>0),'escape');
});
