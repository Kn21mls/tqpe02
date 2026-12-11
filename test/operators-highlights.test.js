import test from 'node:test';
import assert from 'node:assert/strict';
import {createRoomHub} from '../room-hub.js';
import {createOperatorsRoomRules} from '../room-operators.js';

const version='e'.repeat(64);
function fixture(sessionHighlights) {
  let at=10000;
  const rules=createOperatorsRoomRules({visible:()=>true,cameraPose:pose=>pose,sessionHighlights});
  const hub=createRoomHub({mapVersion:version,now:()=>at,modes:{operators:rules}});
  function open(code,ticket) {
    const frames=[];
    const socket={readyState:1,bufferedAmount:0,send:data=>frames.push(JSON.parse(data))};
    function act(type,data) {hub.receive(socket,{type,...data});}
    act('enter',{mode:'operators',version,code,ticket});
    return {socket,act, frames, hello:frames[0], get snapshot(){return frames.findLast(f=>f.type==='snapshot')?.game.operators;}};
  }
  const tick=(ms=190)=>{at+=ms;hub.tick();};
  const film=(a,b,kind,x=0)=>{
    const pose=()=>{a.act('pose',{pose:[0,1,0,0]});b.act('pose',{pose:[x,1,-2,0]});};
    pose(); tick(175); a.act('operators-record');
    assert.equal(rules.signal(hub.rooms.get(a.hello.code),kind,[x,1,-2],at),true);
    for(let i=0;i<3;i++){tick(185); pose();}
    a.act('operators-stop'); tick();
  };
  return {hub,open,tick,film};
}
test('private highlight selects meaningful sealed tape, current-round playback keeps fetch private, and three recaps survive restore',()=>{
  const sut=fixture(true), a=sut.open(), code=a.hello.code, b=sut.open(code);
  a.act('start');
  for(let round=1;round<=5;round++){
    sut.tick();
    assert.equal(a.snapshot.sessionHighlights,undefined,'not in a filming snapshot');
    if(round===1){
      sut.film(a,b,'stunt'); // Higher score, but not an eligible contribution.
      sut.film(a,b,'comedy');
    }else sut.film(a,b,'creature');
    a.act('operators-review'); sut.tick();
    const highlight=a.snapshot.sessionHighlights;
    assert.equal(highlight.best.clip,round===1 ? 2 : 1);
    assert.deepEqual(b.snapshot.sessionHighlights,highlight);
    assert.equal(a.snapshot.clips[highlight.best.clip-1].frames,undefined);
    if(round===1){
      b.act('operators-play-highlight',{round:0});
      assert.equal(b.frames.at(-1).error,'room-action');
      b.act('operators-play-highlight',{round,clip:1}); sut.tick(620);
      assert.equal(a.snapshot.view.clip,2,'authority resolves best regardless of supplied clip');
      b.act('operators-clip',{round,clip:2});
      assert.equal(b.frames.at(-1).clip.id,2);
      assert.equal(a.frames.some(f=>f.action==='operators-clip'),false);
      const stranger=sut.open(code);
      assert.equal(stranger.hello.error,'room-in-progress');
    }
    if(round<5){ a.act('operators-rematch',{round}); sut.tick(); }
  }
  assert.deepEqual(a.snapshot.sessionHighlights.recent.map(p=>p.round),[2,3,4]);
  assert.ok(a.snapshot.sessionHighlights.recent.every(p=>Object.keys(p).sort().join(',')==='round,score,simulatedViews'));
  const save=sut.hub.checkpoint(code), fresh=fixture(true);
  fresh.tick(20000);
  const bad=structuredClone(save);
  bad.game.operatorsHighlightHistory[0].simulatedViews++;
  assert.equal(fresh.hub.restore(bad),false);
  assert.equal(fresh.hub.restore(save),true);
  const returned=fresh.open(code,a.hello.ticket); fresh.tick();
  assert.deepEqual(returned.snapshot.sessionHighlights,a.snapshot.sessionHighlights);
  const legacy=fixture(false);
  legacy.tick(20000);
  assert.equal(legacy.hub.restore(save),true);
  const old=legacy.open(code,a.hello.ticket);legacy.tick();
  assert.equal(old.snapshot.sessionHighlights,undefined,'default-off restores the current old-viewer payload');
  assert.equal(old.snapshot.result.bestClip,1);
  old.act('operators-play',{round:5,clip:1}); legacy.tick(620);
  assert.equal(old.snapshot.view.clip,1);
  old.act('operators-play-highlight',{round:5});
  assert.equal(old.frames.at(-1).error,'room-action');
});
test('private highlight retained only for an unchanged admitted crew',()=>{
  const sut=fixture(true), a=sut.open(), code=a.hello.code, b=sut.open(code), c=sut.open(code);
  a.act('start');sut.tick();
  sut.film(a,b,'comedy'); a.act('operators-review');sut.tick();
  a.act('operators-rematch',{round:1});sut.tick();
  sut.film(a,b,'comedy'); a.act('operators-review');sut.tick();
  assert.equal(a.snapshot.sessionHighlights.recent.length,1);
  sut.hub.drop(c.socket,true);
  a.act('operators-rematch',{round:2});sut.tick();
  a.act('operators-review');sut.tick();
  assert.deepEqual(a.snapshot.sessionHighlights,{best:null,recent:[]});
});
test('a waiting lobby cannot seed highlights for its first round',()=>{
  const source=fixture(true), host=source.open(), code=host.hello.code;
  const save=source.hub.checkpoint(code);
  save.game.operatorsHighlightHistory=[{round:1,score:12,simulatedViews:172}];

  assert.equal(fixture(true).hub.restore(save),false);
  const off=fixture(false);
  assert.equal(off.hub.restore(save),true);
  const a=off.open(code,host.hello.ticket);
  off.open(code);
  assert.equal(off.hub.checkpoint(code).game.operatorsHighlightHistory,undefined);
  a.act('start');off.tick();
  assert.equal(off.hub.checkpoint(code).game.operatorsHighlightHistory,undefined);
  assert.equal(a.snapshot.sessionHighlights,undefined);
});
