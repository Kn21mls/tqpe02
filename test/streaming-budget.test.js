import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDetailBudget,streamDetailsAllowed} from '../streaming-budget.js';

const position={x:10,z:20}, standing={x:0,z:0}, walking={x:2.5,y:0};

test('optional detail defaults off for potato, low and adaptive',()=>{
  for(const quality of ['potato','low','adaptive',undefined]) assert.equal(streamDetailsAllowed(quality),false);
  for(const quality of ['medium','high']) assert.equal(streamDetailsAllowed(quality),true);
});

test('moves first, waits through slow frames, and rates out background detail on responsive walking',async()=>{
  const calls=[];
  const budget=createDetailBudget((...args)=>calls.push(args),()=>assert.fail('no pending operation'));
  const tick=(time,v=standing,frameMs=16,eligible=true)=>budget.tick(time,position,v,frameMs,eligible);
  tick(0);
  assert.equal(calls.length,0);
  budget.start();
  for(let t=0;t<=500;t+=16) tick(t,standing,49);
  for(let t=500;t<=1000;t+=16) tick(t,{x:4.4,z:.1});
  for(let t=1000;t<=1500;t+=16) tick(t,walking,16,false);
  assert.equal(calls.length,0);
  tick(1500,walking);
  assert.equal(tick(1679,walking),undefined);
  await tick(1680,walking);
  assert.deepEqual(calls,[[position,walking]]);
  tick(1999,walking);
  await tick(2000,walking);
  assert.equal(calls.length,2);
  tick(2050,walking,43);
  assert.equal(budget.mayUpload(),false);
});

test('visibility/pause suspension immediately aborts only one job and no next launch waits off screen',async()=>{
  let finish, aborts=0, launches=0;
  const budget=createDetailBudget(()=>{
    launches++;
    return new Promise(resolve=>{finish=resolve;});
  },()=>{aborts++;finish();});
  const tick=(time,eligible=true)=>budget.tick(time,position,standing,16,eligible);
  budget.start();
  tick(0);
  const first=tick(180);
  assert.equal(budget.mayUpload(),true);
  tick(510);
  assert.equal(launches,1);
  budget.suspend();
  tick(520,false);
  assert.equal(budget.mayUpload(),false);
  await first;
  assert.equal(aborts,1);
  tick(3600,false);
  assert.equal(launches,1);
  tick(4000);
  const second=tick(4180);
  assert.equal(launches,2);
  budget.stop();
  await second;
  tick(6500);
  assert.equal(launches,2);
  assert.equal(aborts,2);
});
