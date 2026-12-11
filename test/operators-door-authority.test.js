import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Matrix4,Vector3} from 'three';
import {createRoomHub} from '../room-hub.js';
import {createSchoolOperatorsRoomRules} from '../room-operators-school.js';
import {sampleOperatorsClip} from '../operators-round.js';

test('only accepted school door commands enter the private clip, not edit claims', () => {
  const arena = {nodes:[0,1,2,3].map(z => ({position:new Vector3(0,0,-z)})),contains:()=>true};
  const gate = {key:'demo-gate',center:[.85,1.2,.3],matrix:new Matrix4().makeTranslation(.85,0,.3).toArray(),
    min:[0,0,0],max:[.05,2,.4]};
  const hit = (origin, heading, reach) => heading.y === -1 && origin.y < reach ? {point:new Vector3(origin.x,0,origin.z)} : null;
  const rules = createSchoolOperatorsRoomRules({arena, hit, interactions:{doors:[gate]}});
  let stamp = 10_000;
  const version = 'a'.repeat(64);
  const hub = createRoomHub({mapVersion:version,modes:{operators:rules},now:()=>stamp});
  function peer(code) {
    const out = [];
    const socket = {readyState:1,bufferedAmount:0,send:text=>out.push(JSON.parse(text))};
    const send = (type,data={}) => hub.receive(socket,{type,...data});
    send('enter',{mode:'operators',version,code});
    return {out,send,get snap(){ return out.findLast(frame=>frame.type==='snapshot'); }};
  }
  const a=peer(), b=peer(a.out[0].code);
  const step = ms => { stamp+=ms; hub.tick(); };
  step(10);
  const pose = (p,value) => p.send('pose',{pose:value,body:0,pitch:0});
  const pa=a.snap.game.lobbySpawn, pb=b.snap.game.lobbySpawn;
  pose(a,pa); pose(b,pb);
  const looking = pa.slice(); looking[3] = Math.atan2(pa[0]-gate.center[0],pa[2]-gate.center[2]);
  step(40); pose(a,looking);
  a.send('start');
  a.send('operators-record');
  step(180);
  a.send('door',{key:'not-real',side:1});
  assert.equal(a.out.at(-1).error,'room-action');
  step(140);
  pose(a,looking);
  a.send('door',{key:'demo-gate',side:-1});
  step(180);
  pose(a,looking);
  a.send('door',{key:'demo-gate',side:1});
  step(180);
  pose(a,pa);
  a.send('operators-review');
  a.send('operators-clip',{clip:1});
  const clip=a.out.findLast(frame=>frame.action==='operators-clip')?.clip;
  assert.ok(clip,'legal clip recorded');
  assert.deepEqual(clip.doorTrack.map(entry=>entry.delta),[[],[['demo-gate',-1]],[['demo-gate',0]]]);
  assert.deepEqual(sampleOperatorsClip(clip,400).doors,[['demo-gate',-1]]);
  assert.deepEqual(sampleOperatorsClip(clip,600).doors,[]);
  assert.deepEqual(clip.events.map(e=>e.kind),['door']);
  assert.equal(clip.score,4,'one accepted in-frame door action, repeats suppressed');
});
