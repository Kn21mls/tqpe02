import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {createRoomHub} from '../room-hub.js';
import {createSchoolOperatorsRoomRules} from '../room-operators-school.js';
import {sampleOperatorsClip} from '../operators-round.js';

test('only a grounded accepted visible teammate emote records one animation event', () => {
  let time = 1000, blocked = false;
  const version='c'.repeat(64);
  const arena={nodes:[0,1,2,3].map(z=>({position:new Vector3(0,0,-z)})),contains:()=>true};
  const hit=(p,d,r)=>d.y===-1 ? (p.y<r ? {point:new Vector3(p.x,0,p.z)} : null) : blocked && r>.14
    ? {point:p.clone().addScaledVector(d,r*.45),distance:r*.45} : null;
  const rules=createSchoolOperatorsRoomRules({arena,hit,interactions:{doors:[]}});
  const hub=createRoomHub({mapVersion:version,modes:{operators:rules},now:()=>time});
  const peer=(code)=>{
    const log=[];
    const socket={readyState:1,bufferedAmount:0,send:body=>log.push(JSON.parse(body))};
    const send=(type,extra)=>hub.receive(socket,{type,...extra});
    send('enter',{mode:'operators',version,code});
    return {log,send,welcome:log[0],get game(){return log.findLast(m=>m.type==='snapshot')?.game;}};
  };
  const a=peer(), b=peer(a.welcome.code);
  const tick=delta=>{time+=delta;hub.tick();};
  tick(20);
  const pa=a.game.lobbySpawn.slice(), pb=b.game.lobbySpawn.slice();
  pa[3]=0;
  const refresh=(body=0,y=0)=>{
    a.send('pose',{pose:pa,pitch:-.35,body:0});
    b.send('pose',{pose:[pb[0],pb[1]+y,pb[2],pb[3]],pitch:0,body});
  };
  refresh();
  a.send('start');
  a.send('operators-record');
  b.send('emote',{emote:'not-authored'});
  assert.equal(b.log.at(-1).error,'room-action');
  b.send('operators-signal',{kind:'comedy',position:pb.slice(0,3)});
  assert.equal(b.log.at(-1).error,'room-action','no direct scoring message');
  a.send('emote',{emote:'wave'}); // self cannot score the clip
  blocked=true;
  tick(130);
  refresh();
  b.send('emote',{emote:'wave'});
  assert.equal(a.log.at(-1).action,'emote','a valid emote still animates live');
  blocked=false;
  tick(4050);
  refresh(2,.2);
  b.send('emote',{emote:'clap'});
  assert.equal(b.log.at(-1).error,'room-action','not airborne');
  tick(100);
  refresh();
  b.send('emote',{emote:'clap'});
  b.send('emote',{emote:'clap'});
  assert.equal(b.log.at(-1).error,'room-action','cooldown prevents stacking');
  tick(180);
  refresh();
  tick(150);
  refresh();
  a.send('operators-review');
  a.send('operators-clip',{clip:1});
  const clip=a.log.findLast(m=>m.action==='operators-clip')?.clip;
  assert.ok(clip);
  assert.equal(clip.score,12);
  assert.deepEqual(clip.events.map(({kind,animation})=>[kind,animation]),[['comedy',{id:b.welcome.id,emote:'clap'}]]);
  const frame=sampleOperatorsClip(clip,clip.duration);
  assert.equal(frame.events[0].animation.emote,'clap');
  frame.events[0].animation.emote='tamper';
  assert.equal(clip.events[0].animation.emote,'clap');
});
