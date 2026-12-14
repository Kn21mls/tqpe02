import test from 'node:test';
import assert from 'node:assert/strict';
import {createBallastCue,createBuildingAudio} from '../building-audio.js';

test('quiet fan starts late, caches the asset and clears a pending decode on mute', async()=>{
  const jobs = new Map();
  const events=[];
  let id=0, allowed=true, loads=0, finish;
  const layer=createBuildingAudio({
    random:()=>.5, canPlay:()=>allowed,
    prepare:()=>{loads++;return new Promise(resolve=>{finish=resolve})},
    play:(value)=>events.push(value),
    schedule:(fn,ms)=>{jobs.set(++id,[fn,ms]);return id},
    cancel:(key)=>jobs.delete(key),
  });
  const next=()=>{
    const [key,[fn,ms]]=jobs.entries().next().value;
    jobs.delete(key);
    return {done:fn(),ms};
  };
  layer.start(); layer.start();
  assert.equal(jobs.size,1);assert.equal(loads,0);
  const first=next();
  assert.equal(first.ms,26750);
  await Promise.resolve();
  assert.equal(loads,1);
  layer.stop();finish({sample:true});await first.done;
  assert.equal(jobs.size,0);assert.deepEqual(events,[]);
  layer.start();allowed=false;
  await next().done;
  assert.equal(loads,1);assert.deepEqual(events,[]);
  allowed=true;
  const last=next();assert.equal(last.ms,60000);await last.done;
  assert.deepEqual(events,[{sample:true}]);assert.equal(loads,1);
  layer.stop();assert.equal(jobs.size,0);
});

test('real fixture restoration signal can play once in a series, not every fixture or packet', () => {
  const allow=createBallastCue();
  assert.equal(allow(NaN),false);
  assert.equal(allow(2),true);
  assert.equal(allow(2.7),false);
  assert.equal(allow(6.7),false);
  assert.equal(allow(7),true);
});
