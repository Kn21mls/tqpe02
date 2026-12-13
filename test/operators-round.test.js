import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOperatorsRound, operatorsRules, sampleOperatorsClip} from '../operators-round.js';

const camera = [0, 1.6, 0, 0, 0];
const friend = [0, 1.6, -2, 0, 0];
const start = 10_000;

test('requires 2–4 distinct members and an explicit visibility authority', () => {
  for (const ids of [['a'], ['a', 'a'], ['a', 'b', 'c', 'd', 'e']]) {
    assert.throws(() => createOperatorsRound(ids, start), TypeError);
  }
  const round = createOperatorsRound(['a', 'b', 'c', 'd'], start);
  assert.equal(round.snapshot('x'), null);
  assert.equal(round.pose('a', camera, start), true);
  assert.equal(round.pose('b', friend, start), true);
  assert.equal(round.command('a', 'offer', start, 'b'), false);
});

test('handoff requires fresh nearby visible poses, recipient acceptance and expires', () => {
  let clear = true;
  const round = createOperatorsRound(['a', 'b', 'c'], start, {visible: () => clear});
  const poseAt = at => {
    round.pose('a', camera, start + at);
    round.pose('b', friend, start + at);
    return start + at;
  };
  assert.equal(round.command('b', 'record', poseAt(0)), false);
  assert.equal(round.command('a', 'offer', start, 'b'), true);
  assert.deepEqual(round.snapshot('b').handoff, {from: 'a', to: 'b', expires: 3000});
  assert.equal(round.snapshot('c').handoff, null);
  assert.equal(round.command('c', 'accept', start), false);
  clear = false;
  assert.equal(round.command('b', 'accept', poseAt(400)), false);
  clear = true;
  assert.equal(round.command('b', 'accept', poseAt(3001)), false);
  assert.equal(round.command('a', 'offer', poseAt(3002), 'b'), true);
  assert.equal(round.command('b', 'accept', poseAt(3500)), true);
  assert.equal(round.snapshot('a').holder, 'b');
  round.disconnect('b', start + 3500);
  assert.equal(round.snapshot('c').holder, 'a');
});

test('VHS records moving viewpoint, only visible actors and authoritative in-frame events', () => {
  const round = createOperatorsRound(['a', 'b', 'c'], start, {visible: (_, to) => to[0] < 4});
  round.pose('a', camera, start);
  round.pose('b', friend, start);
  round.pose('c', [0, 0, 4, 0], start);
  assert.ok(round.command('a', 'record', start));
  assert.equal(round.command('a', 'signal', start, 'anomaly'), false);
  assert.ok(round.signal('anomaly', [0, 1.7, -4], start));
  assert.equal(round.signal('anomaly', [0, 1.7, -4], start + 5), false);
  assert.equal(round.signal('creature', [4, 1.7, -8], start + 6), false);
  assert.equal(round.signal('creature', [0, 0, 8], start + 7), false);
  assert.equal(round.signal('stunt', [0, 0, -42], start + 8), false);
  const next = [1.5, 1.7, 0, .12, .1];
  round.pose('a', next, start + 250);
  round.pose('b', friend, start + 250);
  round.tick(start + 250);
  assert.ok(round.signal('stunt', [0, 1.7, -4], start + 280));
  round.tick(start + 460);
  assert.ok(round.command('a', 'stop', start + 625));
  assert.equal(round.clip('a', 1), null);
  round.tick(start + operatorsRules.roundMs);
  const score = round.snapshot('b').clips[0];
  assert.equal(score.score, 70);
  assert.ok(score.views > 70 * 12);
  assert.ok(round.command('b', 'play', start + operatorsRules.roundMs + 100, 1));
  assert.deepEqual(round.snapshot('a').view, round.snapshot('c').view);
  const clip = round.clip('b', 1);
  const frame = sampleOperatorsClip(clip, 125);
  assert.deepEqual(frame.camera.slice(0, 3).map(n => Math.round(n * 100)), [75, 165, 0]);
  assert.deepEqual(frame.actors.map(([actor]) => actor), ['b']);
  assert.deepEqual(frame.events.map(e => e.kind), ['anomaly']);
  assert.deepEqual(sampleOperatorsClip(clip, 999999).events.map(e => e.kind), ['anomaly', 'stunt']);
  assert.equal(round.clip('x', 1), null);
  clip.frames[0].camera[0] = 999;
  assert.equal(round.clip('a', 1).frames[0].camera[0], 0, 'do not mutate stored clips');
});

test('sampling is bounded and the round closes on the authoritative deadline', () => {
  const r = createOperatorsRound(['a', 'b'], start);
  for (let attempt = 0; attempt < operatorsRules.maxClips; attempt++) {
    const at = start + attempt * (operatorsRules.clipMs + 100);
    r.pose('a', camera, at);
    assert.ok(r.command('a', 'record', at));
    for (let delta = 1; delta <= operatorsRules.clipMs + 1; delta += 15) {
      const stamp = at + delta;
      r.pose('a', camera, stamp);
      r.tick(stamp);
    }
  }
  r.pose('a', camera, start + 160000);
  assert.equal(r.command('a', 'record', start + 160000), false);
  assert.equal(r.command('a', 'record', start), false);
  r.tick(start + operatorsRules.roundMs + 500);
  const snap = r.snapshot('a');
  assert.equal(snap.phase, 'review');
  assert.equal(snap.clips.length, operatorsRules.maxClips);
  for (const {id, duration} of snap.clips) {
    assert.equal(duration, operatorsRules.clipMs);
    assert.ok(r.clip('a', id).frames.length <= (operatorsRules.clipMs / operatorsRules.sampleMs + 1));
  }
});

test('private replay stores authoritative door states as bounded time changes', () => {
  let open = [];
  const r = createOperatorsRound(['a','b'],start,{doors:() => open});
  r.pose('a',camera,start);
  r.command('a','record',start);
  open = [['door.1',-1]];
  r.captureDoors(start+175);
  r.captureDoors(start+180); // no duplicate
  r.pose('a',camera,start+260);
  r.tick(start+260);
  open = [];
  r.captureDoors(start+530);
  r.finish(start+610);
  assert.equal(r.snapshot('a').clips[0].doorTrack, undefined);
  const clip = r.clip('b',1);
  assert.equal(clip.doorTrack.length,3);
  assert.deepEqual(sampleOperatorsClip(clip,0).doors,[]);
  assert.deepEqual(sampleOperatorsClip(clip,300).doors,[['door.1',-1]]);
  assert.deepEqual(sampleOperatorsClip(clip,600).doors,[]);
});

test('clip tracks only visible actors and authentic feet/posture independently of the eye trajectory', () => {
  const r = createOperatorsRound(['a','b','c'],start,{visible:(_,point)=>point[0]<.9});
  r.pose('a',camera,start);
  r.pose('b',friend,start,start,[0,0]);
  r.pose('c',[1,1.6,-2,0],start,start,[0,0]);
  r.command('a','record',start);
  r.pose('a',camera,start+250);
  r.pose('b',[.25,1.26,-2,0],start+250,start+250,[.34,2]);
  r.pose('c',[1,1.6,-2,0],start+250,start+250,[0,0]);
  r.tick(start+250);
  r.finish(start+620);
  const clip=r.clip('a',1);
  const [id,cam,motion]=sampleOperatorsClip(clip,125).actors[0];
  assert.equal(id,'b');
  assert.equal(cam[0],.125);
  assert.equal(motion.feet,.17);
  assert.equal(motion.speed,1);
  assert.equal(sampleOperatorsClip(clip,250).actors[0][2].flags,2);
  assert.equal(sampleOperatorsClip(clip,250).actors.length,1);
});

test('the same approved event spot cannot inflate originality/views, even after an archive resumes', () => {
  const r = createOperatorsRound(['a','b'],start,{visible:()=>true});
  const record = (stamp, kind, position) => {
    r.pose('a',camera,stamp);
    assert.ok(r.command('a','record',stamp));
    assert.ok(r.signal(kind,position,stamp));
    r.pose('a',camera,stamp+250); r.tick(stamp+250);
    r.pose('a',camera,stamp+510); r.tick(stamp+510);
    r.command('a','stop',stamp+600);
  };
  record(start,'door',[0,1.2,-4]);
  record(start+3000,'door',[.1,1.25,-3.99]);
  record(start+6000,'stunt',[.1,1.25,-3.99]);
  r.finish(start+6700);
  assert.deepEqual(r.snapshot('b').clips.map(clip=>clip.score),[4,0,20]);
  assert.equal(r.clip('b',2).events[0].original,false,'same category in the accepted cell is a retained but unscored event');
  assert.equal(r.snapshot('b').clips[1].views,0);
  r.reviewRequest('a',1);
  assert.equal(r.snapshot('b').clips[0].reviewers,0,'opening requests only count after shared selection');
  assert.ok(r.command('b','play',start+6800,1));
  r.reviewRequest('outsider',1);
  r.reviewRequest('a',1); r.reviewRequest('a',1); r.reviewRequest('b',1);
  const before = r.snapshot('b').clips[0];
  assert.equal(before.reviewers,2);
  const rr = createOperatorsRound(['a','b'],start,{archive:r.checkpoint()});
  rr.reviewRequest('b',1);
  assert.deepEqual(rr.snapshot('b').clips[0],before,'reconnect/re-request does not add an extra person or views');
});

test('team result is viewer-independent after review and never exposes requester identities or world poses', () => {
  const r = createOperatorsRound(['a','b','c'],start,{visible:()=>true});
  r.pose('a',camera,start);
  r.command('a','record',start);
  r.signal('door',[0,1.6,-4],start);
  r.pose('a',camera,start+300);
  r.tick(start+300);
  assert.equal(r.snapshot('b').result,undefined,'no running score feed during capture');
  r.finish(start+610);
  r.command('a','play',start+700,1);
  r.reviewRequest('a',1);
  r.reviewRequest('a',1);
  r.reviewRequest('b',1);
  const a = r.snapshot('a'), b = r.snapshot('b');
  assert.deepEqual(a.result,b.result);
  assert.deepEqual(a.result,{clips:1,score:4,simulatedViews:a.clips[0].views,originalEvents:1,
    repeatedEvents:0,teamRequesters:2,bestClip:1,targetReached:false});
  assert.equal(r.snapshot('outsider'),null);
  assert.ok(!JSON.stringify(a.result).includes('"a"'));
  assert.ok(!('frames' in a.clips[0]));
  assert.equal(createOperatorsRound(['a','b','c'],start,{archive:r.checkpoint()}).snapshot('b').result.teamRequesters,2);
});

test('crew target is static at filming and sealed views, not replay requests, decide success', () => {
  const r = createOperatorsRound(['a','b'],start,{visible:()=>true});
  assert.deepEqual(r.snapshot('a').target,{kind:'simulatedViews',amount:160});
  assert.equal(r.snapshot('a').result,undefined);
  assert.equal(createOperatorsRound(['a','b','c'],start).snapshot('b').target.amount,320);
  assert.equal(createOperatorsRound(['a','b','c','d'],start).snapshot('d').target.amount,500);
  r.pose('a',camera,start);
  r.command('a','record',start);
  assert.ok(r.signal('stunt',[0,1.4,-4],start));
  r.pose('a',camera,start+400); r.tick(start+400);
  r.finish(start+620);
  const before=r.snapshot('b').result;
  assert.equal(before.targetReached,true);
  assert.ok(r.command('a','play',start+630,1));
  for (let i=0;i<5;i++) r.reviewRequest('a',1);
  assert.equal(r.snapshot('b').result.simulatedViews,before.simulatedViews);
  assert.equal(r.snapshot('b').result.targetReached,true);
  const restored = createOperatorsRound(['a','b'],start,{archive:r.checkpoint()});
  assert.deepEqual(restored.snapshot('a').target,r.snapshot('a').target);
  assert.deepEqual(restored.snapshot('a').result,r.snapshot('a').result);
});

test('nearest handoff skips occluded peers and does not bypass acceptance', () => {
  const r = createOperatorsRound(['a','b','c','d'],start,{visible:(_,to)=>to[2] !== -1});
  for (const [id,z] of [['a',0],['b',-1],['c',-2.3],['d',-1.5]]) {
    r.pose(id,[0,1.6,z,0,0],start);
  }
  assert.equal(r.command('b','nearest',start),false);
  assert.equal(r.command('a','nearest',start,'c'),true);
  assert.equal(r.snapshot('a').handoff.to,'d');
  assert.equal(r.snapshot('a').holder,'a');
  assert.equal(r.command('c','accept',start),false);
  assert.equal(r.command('d','accept',start),true);
  assert.equal(r.command('d','nearest',start+501),false);
});

test('shots are counted while filming but only sealed clips expose categories', () => {
  const r = createOperatorsRound(['a','b'],start,{visible:()=>true});
  r.pose('a',camera,start);
  r.command('a','record',start);
  r.signal('door',[0,1.6,-4],start);
  r.tick(start+250);
  r.command('a','stop',start+780);
  assert.equal(r.snapshot('b').takeCount,1);
  assert.deepEqual(r.snapshot('b').clips,[]);
  r.finish(start+810);
  const [take] = r.snapshot('b').clips;
  assert.deepEqual(take.kinds,['door']);
  assert.equal(take.events,undefined);
  assert.equal(take.frames,undefined);
});

test('a continuous shot reveals one pupil only on tape, with a shared rewindable highlight', () => {
  let clear = true;
  const round = createOperatorsRound(['a','b'],start,{
    visible:()=>clear, findWitness:()=>[1,0,-6],
  });
  const shoot = ms => {
    const at = start+ms;
    round.pose('a',camera,at);
    round.pose('b',friend,at);
    round.tick(at);
  };
  shoot(0);
  assert.ok(round.command('a','record',start));
  for (let i=125;i<=6500;i+=125) {
    clear = i !== 2000;
    shoot(i);
  }
  const live = round.snapshot('a');
  assert.equal(live.framed,1);
  assert.equal(live.locked,true);
  assert.equal(JSON.stringify(live).includes('witness'),false);
  assert.equal(round.command('a','highlight',start+6500,1),false);
  round.finish(start+6600);
  const clip = round.clip('b',1);
  assert.equal(clip.events.length,1);
  const peak = clip.events[0].at;
  assert.equal(peak,5125,'losing line of sight restarts continuous framing');
  assert.equal(sampleOperatorsClip(clip,peak-1).witness,undefined);
  assert.deepEqual(sampleOperatorsClip(clip,peak).witness.slice(0,3),[1,0,-6]);
  assert.ok(round.command('b','highlight',start+6700,1));
  assert.equal(round.snapshot('a').view.offset,peak-1250);
  const restored = createOperatorsRound(['a','b'],start,{archive:round.checkpoint()});
  assert.deepEqual(restored.snapshot('b').view,round.snapshot('a').view);
  assert.ok(restored.command('a','play',start+6800,1));
  assert.equal(restored.snapshot('b').view.offset,undefined);
});

test('duet requires two credited reverse angles and cuts on the shared clock after restore', () => {
  const r = createOperatorsRound(['a','b'],start,{visible:()=>true});
  const pose = t => {r.pose('a',camera,t);r.pose('b',[0,1.6,-2,Math.PI,0],t);r.tick(t);};
  const take = (who,t,point) => {
    pose(t);
    assert.ok(r.command(who,'record',t));
    assert.ok(r.signal('stunt', point, t+10));
    for(let dt=125;dt<=750;dt+=125) pose(t+dt);
    assert.ok(r.command(who,'stop',t+760));
  };
  take('a',start,[0,1,-2]);
  assert.equal(r.snapshot('a').duet,undefined);
  assert.ok(r.command('a','offer',start+770,'b'));
  assert.ok(r.command('b','accept',start+790));
  take('b',start+3000,[0,1,0]);
  r.finish(start+4000);
  assert.ok(r.snapshot('a').duet);
  assert.ok(r.command('b','duet',start+4200));
  const saved = r.checkpoint();
  assert.equal(saved.view.at,4200,'checkpoint retains the action time for older authorities');
  assert.equal(saved.view.delay,operatorsRules.reviewLeadMs);
  assert.equal(r.snapshot('a').view.at,5100,'even an old client reads the scheduled start');
  assert.equal(r.snapshot('a').view.delay,undefined);
  const legacy = createOperatorsRound(['a','b'],start,{archive:{...saved,view:{...saved.view,delay:undefined}}});
  assert.equal(legacy.snapshot('a').view.at,4200,'prior checkpoints still start immediately');
  const restored = createOperatorsRound(['a','b'],start,{archive:saved});
  restored.tick(start+6799);
  assert.equal(restored.snapshot('b').view.clip,1);
  restored.tick(start+6800);
  assert.deepEqual(restored.snapshot('b').view,{clip:2,at:6800,offset:0,by:'b',cut:2});
  assert.ok(restored.command('a','play',start+6900,1));
  restored.tick(start+12000);
  assert.equal(restored.snapshot('b').view.clip,1);
});
