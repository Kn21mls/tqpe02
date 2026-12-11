import assert from 'node:assert/strict';
import test from 'node:test';
import {createLocalAchievements} from '../local-achievements.js';

const store = (data = new Map()) => () => ({
  getItem:key=>data.get(key),
  setItem:(key,value)=>data.set(key,value),
});
const finish = {phase:'finished',total:3,next:3,elapsed:7200};

test('real activity completion facts earn bounded catalog XP exactly once', () => {
  const s=store(), progress=createLocalAchievements({storage:s,clock:()=>1000});
  assert.deepEqual(progress.snapshot(), {scope:'device',xp:0,level:1,achievements:[]});
  assert.equal(progress.observe('basket',1).id, 'first-basket');
  assert.equal(progress.observe('basket',40),null);
  assert.equal(progress.observe('bottle',{outcome:'landed',streak:1}).xp,10);
  assert.equal(progress.observe('tennis',{phase:'returned',streak:2}).xp,15);
  assert.equal(progress.observe('course', finish).event,'course');
  const result=progress.snapshot();
  assert.equal(result.xp,50);
  assert.equal(result.level,2);
  assert.deepEqual(createLocalAchievements({storage:s}).snapshot(),result);
  assert.throws(()=>result.achievements.push('fake'), TypeError);
});

test('uncompleted or corrupted facts and unknown IDs cannot earn XP', () => {
  const data=new Map([['nis-local-earned-v1:not-a-catalogue-id','9999999'],['nis-local-earned-v1:first-flip','non-date']]);
  const progress=createLocalAchievements({storage:store(data),clock:()=>2200});
  for (const [event, evidence] of [['basket',0],['basket',Infinity],['bottle',{outcome:'missed',streak:9}],
    ['tennis',{phase:'miss',streak:9}],['tennis',{phase:'returned',streak:1}],['course',{...finish,total:2}],
    ['course',{...finish,phase:'cancelled'}],['course',{...finish,elapsed:100000}],['toString',finish],
    ['onlineWin',true],['profile-claimed-xp',2000]]) {
    assert.equal(progress.observe(event,evidence),null,event);
  }
  assert.equal(progress.snapshot().xp,0);
  assert.equal(progress.observe('bottle',{outcome:'landed',streak:1}).xp,10);
});

test('quick replays and separate tabs cannot add XP twice', () => {
  const storage=store(), first=createLocalAchievements({storage,clock:()=>6000}), second=createLocalAchievements({storage,clock:()=>7000});
  first.observe('course',finish);
  assert.equal(second.observe('course',finish),null);
  assert.equal(second.snapshot().xp,15);
  second.observe('basket',1);
  assert.equal(first.snapshot().xp,25);
  assert.equal(first.snapshot().achievements.find(a=>a.id==='first-course').at,6000);
});

test('disabled storage keeps session awards but does not claim durable or online progress', () => {
  const storage=()=>{throw Error('blocked');}, progress=createLocalAchievements({storage,clock:()=>4000});
  progress.observe('basket',1);
  assert.equal(progress.snapshot().xp,10);
  assert.equal(progress.observe('basket',2),null);
  assert.equal(createLocalAchievements({storage}).snapshot().xp,0);
});

test('a paper plane earns its once-only starter award after a completed physical glide', () => {
  const storage=store(), live=createLocalAchievements({storage,clock:()=>8000});
  for (const distance of [undefined,null,0,.5,.999,Infinity,120,{distance:4},'8']) {
    assert.equal(live.observe('plane',distance),null);
  }
  assert.equal(live.observe('plane',1.25)?.id,'first-glide');
  assert.equal(live.observe('plane',8),null);
  assert.equal(live.snapshot().xp,10);
  assert.deepEqual(createLocalAchievements({storage}).snapshot(),live.snapshot());
});
