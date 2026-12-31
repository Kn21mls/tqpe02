import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canRetryFullMap,createDetailBudget,roomStreamMode,streamDetailsAllowed} from '../streaming-budget.js';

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

test('on a weak computer detail comes while the player stands still',async()=>{
  const calls=[], budget=createDetailBudget((...args)=>calls.push(args),()=>{});
  const tick=(time,v=standing)=>budget.tick(time,position,v,95,true);
  budget.start();
  for(let t=0;t<=3000;t+=100) tick(t,walking);
  assert.equal(calls.length,0);
  for(let t=3100;t<=4300;t+=100) tick(t);
  assert.equal(calls.length,0);
  await tick(4500);
  assert.equal(calls.length,1);
  assert.equal(budget.mayUpload(),true);
  tick(4600,walking);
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

test('auto RC07 streaming is limited to weak desktop Chromium, overrideable, with safe stock fallback', () => {
  const recipe = {rc07:true,capable:true,quality:'low',userAgent:'X11 Chrome/153.0.0'};
  assert.equal(roomStreamMode(recipe), 'automatic');
  assert.equal(roomStreamMode({...recipe,quality:'high'}), 'full');
  assert.equal(roomStreamMode({...recipe,requested:'0'}), 'full');
  assert.equal(roomStreamMode({...recipe,requested:'1',userAgent:'Safari/153'}), 'explicit');
  assert.equal(roomStreamMode({...recipe,userAgent:'Android Chrome/153 Mobile'}), 'full');
  assert.equal(roomStreamMode({...recipe,userAgent:'Safari/153'}), 'full');
  assert.equal(roomStreamMode({...recipe,capable:false,requested:'1'}), 'full');
  assert.equal(roomStreamMode({...recipe,rc07:false,requested:'1'}), 'full');
  assert.equal(canRetryFullMap('automatic',{aborted:false},false,false),true);
  assert.equal(canRetryFullMap('automatic',{aborted:true},false,false),false);
  assert.equal(canRetryFullMap('automatic',{aborted:false},true,false),false);
  assert.equal(canRetryFullMap('automatic',{aborted:false},false,true),false);
  assert.equal(canRetryFullMap('explicit',{aborted:false},false,false),false);
});
