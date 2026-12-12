import assert from 'node:assert/strict';
import test from 'node:test';
import {createLocalAchievements, nextBinPrecisionTarget} from '../local-achievements.js';

const store = (data = new Map()) => () => ({
  getItem:key=>data.get(key),
  setItem:(key,value)=>data.set(key,value),
});
const finish = {phase:'finished',total:3,next:3,elapsed:7200};

test('real activity completion facts earn bounded catalog XP exactly once', () => {
  const s=store(), progress=createLocalAchievements({storage:s,clock:()=>1000});
  assert.deepEqual(progress.snapshot(), {scope:'device',xp:0,level:1,achievements:[],titles:[],featuredTitle:null});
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

test('private titles are unlocked by achievement sets rather than editable title or aggregate XP keys', () => {
  const storage=store(new Map([['nis-local-title','free-play-allrounder'],['nis-local-xp','999999']]));
  const live=createLocalAchievements({storage,clock:()=>9000});
  assert.equal(live.snapshot().featuredTitle,null);
  live.observe('plane',1.25);
  assert.equal(live.snapshot().featuredTitle.id,'paper-pilot');
  live.observe('course',finish);
  assert.equal(live.snapshot().featuredTitle.id,'route-runner');
  live.observe('basket',1);
  assert.equal(live.snapshot().level,2);
  assert.equal(live.snapshot().featuredTitle.id,'route-runner');
  live.observe('bottle',{outcome:'landed',streak:1});
  assert.equal(live.snapshot().featuredTitle.id,'trick-shot');
  live.observe('tennis',{phase:'returned',streak:2});
  const snapshot=live.snapshot();
  assert.equal(snapshot.level,3);
  assert.equal(snapshot.xp,60);
  assert.equal(snapshot.featuredTitle.id,'free-play-allrounder');
  assert.equal(snapshot.titles.length,4);
  assert.ok(snapshot.titles.every(Object.isFrozen));
  assert.throws(()=>snapshot.titles.splice(0),TypeError);
  assert.deepEqual(createLocalAchievements({storage}).snapshot(),snapshot);
});

test('clean volley is a separate once-only device award, never an ordinary or incomplete rally', () => {
  const storage=store(), progress=createLocalAchievements({storage,clock:()=>9500});
  for (const bad of [{phase:'completed', catches:2},{phase:'returned',streak:3},{phase:'running',catches:3}])
    assert.equal(progress.observe('tennisVolley',bad),null);
  assert.equal(progress.observe('tennis',{phase:'returned',streak:3})?.id,'wall-rally');
  assert.equal(progress.observe('tennisVolley',{phase:'completed',catches:3})?.id,'clean-wall-rally');
  assert.equal(progress.observe('tennisVolley',{phase:'completed',catches:3}),null);
  assert.equal(createLocalAchievements({storage}).snapshot().xp,30);
});

test('paper distance tiers require fresh unrounded evidence and a far first shot awards both once', () => {
  const storage=store(new Map([['nis-bin-precision-best-cm:school','900']]));
  const progress=createLocalAchievements({storage,clock:()=>9600});
  assert.equal(nextBinPrecisionTarget(null),null);
  assert.equal(nextBinPrecisionTarget(progress.snapshot()),2);
  assert.equal(progress.snapshot().xp,0,'the legacy PB is not achievement evidence');
  for (const distance of [NaN,Infinity,1.9999,'2.5',12.01,{distance:2.5}])
    assert.equal(progress.observeBinPrecision(distance),null);
  assert.equal(progress.observeBinPrecision(2.5).id,'paper-precision-25dm');
  assert.equal(progress.observeBinPrecision(2.5),null);
  assert.equal(progress.observeBinPrecision(3.5),null);
  const reloaded=createLocalAchievements({storage}).snapshot();
  assert.equal(reloaded.xp,25);
  assert.equal(reloaded.achievements.length,2);
  assert.equal(reloaded.featuredTitle.id,'paper-sharpshooter');
  assert.equal(nextBinPrecisionTarget(reloaded),null);
  const near=createLocalAchievements({storage:store(),clock:()=>9600});
  assert.equal(near.observeBinPrecision(2.4999).id,'paper-precision-2m');
  assert.equal(nextBinPrecisionTarget(near.snapshot()),2.5,'a rounded HUD value does not unlock the far tier');
});
