import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRoomHub} from '../room-hub.js';
import {createOperatorsRoomRules} from '../room-operators.js';

test('fresh private authority restores sealed clip and clock, requires tickets and drops pending live inputs', () => {
  const mapVersion = 'a'.repeat(64);
  let now = 10000;
  function create() {
    const rules = createOperatorsRoomRules({visible:()=>true,cameraPose:pose=>pose});
    const hub = createRoomHub({mapVersion,modes:{operators:rules},now:()=>now});
    return {hub,rules};
  }
  const peer = (instance, code, ticket) => {
    const frames = [];
    const socket = {readyState:1,bufferedAmount:0,send:body=>frames.push(JSON.parse(body))};
    const send = (type,data) => instance.hub.receive(socket,{type,...data});
    send('enter',{mode:'operators',version:mapVersion,code,ticket});
    return {send,frames,welcome:frames[0],get game(){return frames.findLast(f=>f.type==='snapshot')?.game;}};
  };
  const step = (ms, instance) => {now+=ms;instance.hub.tick();};
  const initial=create(), a=peer(initial), code=a.welcome.code, b=peer(initial,code);
  a.send('start');
  const aPose=[0,1,0,0], bPose=[0,1,-2,0];
  a.send('pose',{pose:aPose}); b.send('pose',{pose:bPose});
  a.send('operators-record');
  assert.ok(initial.rules.signal(initial.hub.rooms.get(code),'stunt',[0,1,-2],now));
  step(250,initial);
  a.send('pose',{pose:aPose});
  step(180,initial);
  a.send('pose',{pose:aPose});
  step(210,initial);
  a.send('operators-stop');
  a.send('pose',{pose:aPose}); b.send('pose',{pose:bPose});
  a.send('operators-offer',{target:b.welcome.id});
  a.send('operators-record'); // this pending clip must not reappear
  const saving = initial.hub.checkpoint(code);
  assert.equal(saving.game.operatorsArchive.clips.length,1);
  assert.equal(saving.game.operatorsArchive.active,undefined);
  const replacement=create();
  step(350,initial);
  assert.equal(replacement.hub.restore({...saving,version:'b'.repeat(64)}),false);
  assert.equal(replacement.hub.restore({...saving,game:{...saving.game,operatorsArchive:{version:-1}}}),false);
  const changedArchive=edit=>{
    const bad=structuredClone(saving);
    edit(bad.game.operatorsArchive.clips[0]);
    return bad;
  };
  for (const edit of [
    clip=>{clip.events[0].original=false;},
    clip=>{clip.events[0].at=clip.duration+1;},
    clip=>{clip.events[0].kind='unrecognized';},
    clip=>{clip.events[0].at=-1;},
    clip=>{clip.events[0].position=[0,1];},
    clip=>{clip.events[0].unrecognized='ignored-by-old-reader';},
    clip=>{clip.views++;},
    clip=>{clip.score++;},
  ]) assert.equal(replacement.hub.restore(changedArchive(edit)),false);
  assert.equal(replacement.hub.restore(saving),true);
  const outsider = peer(replacement,code);
  assert.equal(outsider.welcome.error,'room-in-progress');
  const ar=peer(replacement,code,a.welcome.ticket), br=peer(replacement,code,b.welcome.ticket);
  assert.equal(ar.welcome.id,a.welcome.id);
  assert.equal(br.welcome.id,b.welcome.id);
  step(40,replacement);
  assert.equal(ar.game.operators.holder,null);
  assert.equal(ar.game.operators.handoff,null);
  assert.equal(ar.game.operators.recording,null);
  ar.send('operators-review');
  ar.send('operators-play',{clip:1});
  step(550,replacement);
  const originalView=ar.game.operators.view;
  assert.equal(ar.game.operators.clips[0].score,20);
  assert.equal(ar.game.operators.clips.length,1);
  const reviewSaving=replacement.hub.checkpoint(code);
  const review=create();
  step(210,replacement);
  assert.equal(review.hub.restore(reviewSaving),true);
  const last=peer(review,code,a.welcome.ticket);
  step(50,review);
  assert.deepEqual(last.game.operators.view,originalView);
  assert.ok(last.game.operators.now > originalView.at);
  last.send('operators-clip',{clip:1});
  assert.equal(last.frames.findLast(m=>m.action==='operators-clip')?.clip.score,20);
});
