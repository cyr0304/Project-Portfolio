import test from 'node:test';
import assert from 'node:assert/strict';
import { Run, difficulty, fruitParty, sweptHit, segmentDistanceSquared } from '../dist/core.js';

test('a high-speed stroke crossing a fruit hits even with both endpoints outside',()=>{
  assert.equal(sweptHit({x:-100,y:0},{x:100,y:0},{x:0,y:0},{x:0,y:0},.5),true);
  assert.equal(sweptHit({x:-100,y:2},{x:100,y:2},{x:0,y:0},{x:0,y:0},.5),false);
  assert.equal(segmentDistanceSquared({x:0,y:0},{x:0,y:0},{x:3,y:4}),25);
});
test('relative collision handles fruit crossing the blade between samples',()=>{
  assert.equal(sweptHit({x:0,y:-1},{x:0,y:1},{x:-1,y:0},{x:1,y:0},.2),true);
});
test('fruit party warns for three seconds, runs seven seconds and repeats every forty',()=>{
  for(const cycle of [1,2,5,100]){
    const start=cycle*40;
    assert.equal(fruitParty(start-3.01).phase,'idle');
    assert.equal(fruitParty(start-3).phase,'warning');
    assert.equal(fruitParty(start-.001).phase,'warning');
    assert.deepEqual(fruitParty(start),{phase:'active',cycle,remaining:7,start});
    assert.equal(fruitParty(start+6.999).phase,'active');
    assert.equal(fruitParty(start+7).phase,'idle');
  }
  assert.equal(fruitParty(0).phase,'idle');
  assert.deepEqual(fruitParty(42),fruitParty(42)); // identical survival time after a pause
});
test('difficulty rises by elapsed time, includes safe intro and stays bounded',()=>{
  assert.equal(difficulty(0).bombChance,0);
  assert.equal(difficulty(19.99).level,1);
  assert.equal(difficulty(20).level,2);
  assert.ok(difficulty(100).interval<difficulty(20).interval);
  assert.equal(difficulty(100000).level,9);
  assert.ok(difficulty(100000).interval>=.82);
  assert.ok(difficulty(100000).bombChance<=.3);
});
test('same stroke creates multi-fruit combos; a new stroke starts a separate combo',()=>{
  const r=new Run();r.slice('orange',1);r.slice('kiwi',1);
  assert.equal(r.slice('watermelon',1,true).gain,35);
  assert.equal(r.bestCombo,3);assert.equal(r.perfects,1);
  assert.equal(r.slice('orange',2).combo,1);assert.equal(r.streak,4);
});
test('streak expires after 1.2 seconds and scoring multiplier is capped',()=>{
  const r=new Run();for(let i=0;i<30;i++)r.slice('orange',i);
  assert.equal(r.slice('orange',31).multiplier,4);
  r.tick(1.21);assert.equal(r.streak,0);assert.equal(r.slice('orange',32).multiplier,1);
});
test('three mistakes end a run, and ended runs cannot keep scoring or lose extra lives',()=>{
  const r=new Run();assert.equal(r.damage(),false);assert.equal(r.damage(true),false);assert.equal(r.damage(),true);
  assert.equal(r.lives,0);assert.equal(r.bombs,1);assert.equal(r.missed,2);
  assert.equal(r.slice('kiwi',1),null);r.damage();assert.equal(r.lives,0);
  r.tick(100);assert.equal(r.time,0);
  r.reset();assert.equal(r.lives,3);assert.equal(r.finished,false);
});
