import assert from 'node:assert/strict';
import test from 'node:test';
import {profileAchievementCatalog,profileTitleCatalog,profileLevelProgress} from '../profile-view-catalog.js';
import {createTestAccountProgress} from '../room-test-profile.js';

test('test profile levels retain the old thresholds and cap',()=>{
  for(const [xp,level,start,next] of [[0,1,0,30],[29,1,0,30],[30,2,30,60],[269,9,240,270],[270,10,270,null],[1_000_000,10,270,null]]){
    assert.deepEqual(profileLevelProgress(xp),{level,levelProgress:{levelStartXp:start,nextLevelAtXp:next,xpToNextLevel:next===null?0:next-xp}});
  }
  for(const bad of [undefined,-1,NaN,Infinity,1.5,'30']) assert.equal(profileLevelProgress(bad),undefined);
  assert.ok(Object.isFrozen(profileTitleCatalog));
  assert.ok(Object.isFrozen(profileTitleCatalog.at(-1).modes));
  assert.equal(new Set(profileTitleCatalog.map(x=>x.id)).size,profileTitleCatalog.length);
});

test('owner cross-mode title derives from old verified history plus distinct new evidence without grants',()=>{
  const subject='test:owner',handle=Object.freeze({}),other=Object.freeze({});
  const lease={id:crypto.randomUUID(),subject,expiresAt:2000};
  const otherLease={id:crypto.randomUUID(),subject:'test:other',expiresAt:2000};
  const legacy={xp:30,eligibleRounds:3,wins:3,relayRounds:0,relayClears:0,bestRelayClears:0};
  let state={rooms:new Map(),bindings:new Map(),accounts:new Map([[subject,legacy]])},writes=0;
  const service=()=>createTestAccountProgress({now:()=>1000,verifySession:h=>h===handle?lease:h===other?otherLease:undefined,
    db:{read:()=>structuredClone(state),transaction(update){
      const next=structuredClone(state);if(!update(next)) return false;state=next;writes++;return true;
    }}});
  const api=service(),own=()=>api.readTestProfile(handle),title='night-school-veteran';
  assert.deepEqual(own().unlockedTitles,['chaos-panelist','chaos-winner','chaos-veteran']);
  assert.deepEqual(own().stats.chaos.recordedOutcomes,{wins:0,losses:0,draws:0});
  assert.deepEqual(Object.keys(own().stats),['chaos']);
  assert.deepEqual(state.accounts.get(subject),legacy);
  assert.equal(writes,0);
  const slot='abcdef0123';
  for(const [mode,winner,resultReason,kind,won,evidence] of [
    ['hunt','students','quota','hunt-repair-quota',true,{huntRepairs:2}],
    ['seek','monster','all-caught','seek-inspection-win',true,{seekFinds:1}],
    ['operators','recorded','review','operators-accepted-clip',false,{qualifiedClips:3}],
  ]){
    assert.ok(!own().unlockedTitles.includes(title));
    const incarnation=crypto.randomUUID();
    assert.ok(api.bindTestSlot(incarnation,slot,handle));
    const fact={incarnation,round:1,mode,winner,resultReason,
      facts:[{key:[incarnation,1,slot,kind,1],id:crypto.randomUUID(),won,...evidence}]};
    assert.ok(api.sealRound(fact));
    assert.equal(api.sealRound(fact),false);
  }
  const view=own();
  assert.equal(view.xp,55);
  assert.equal(view.unlockedTitles.at(-1),title);
  assert.deepEqual(view.stats.hunt,{repairWins:1,verifiedRepairsInWins:2});
  assert.deepEqual(view.stats.seek,{inspectionWins:1,verifiedFindsInWins:1});
  assert.deepEqual(view.stats.operators,{qualifiedRounds:1,qualifiedClips:3});
  assert.equal(view.stats.free,undefined);
  assert.ok(profileAchievementCatalog.filter(x=>x.mode==='free').every(x=>x.status==='pending-authority'));
  assert.deepEqual(view.records,{chaos:{bestRelayClears:0},hunt:{bestRepairsInWin:2},seek:{bestFindsInWin:1},operators:{bestQualifiedClips:3}});
  assert.deepEqual(service().readTestProfile(handle),view);
  assert.ok(!api.readTestProfile(other).unlockedTitles.includes(title));
  assert.equal(api.readTestProfile({...lease}),undefined);
  assert.doesNotMatch(JSON.stringify(view),/test:|abcdef0123/);
  assert.equal(writes,6);
});
