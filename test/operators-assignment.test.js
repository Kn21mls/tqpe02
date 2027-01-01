import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRoomHub} from '../room-hub.js';
import {v108RoomMap} from '../room-map-version.js';
import {Vector3} from 'three';
import {readFile} from 'node:fs/promises';
import {createOperatorsRound, sampleOperatorsClip} from '../operators-round.js';
import {createSchoolOperatorsRoomRules} from '../room-operators-school.js';

const map = JSON.parse(await readFile(new URL('../dist/room-305/school-map.json', import.meta.url)));
const assignment = {v:1, seed:2, round:1, manifest:map.version};
const camera = [0,1.62,0,0,-.12];
const cast = (r,at,{x=0,up=0,yaw=0}={}) => {
  r.pose('a',[...camera.slice(0,3),yaw,-.12],at,at,[0,0]);
  r.pose('b',[x,1.62+up,-2.2,0,0],at,at,[up,up ? 2 : 0]);
  r.tick(at);
};
const gesture = (r,at,x=0,emote='wave') => r.signal('comedy',[x,1.2,-2.2],at,{id:'b',emote});
const create = options => createOperatorsRound(['a','b'],0,{assignment,visible:()=>true,...options});

test('shot list rejects idle framing, out-of-lens cues and blocked actors; no scoring by command',()=>{
  let blocked=false;
  const r=create({findWitness:()=>[.8,0,-5], visible:()=>!blocked});
  cast(r,0);
  r.command('a','record',0);
  for (let t=125;t<=5000;t+=125) cast(r,t);
  assert.equal(r.command('a','signal',5000,'creature'),false);
  assert.equal(r.signal('stunt',[0,1.2,-2.2],5000),false);
  blocked=true;
  assert.equal(gesture(r,5000),false);
  blocked=false;
  cast(r,5125,{yaw:Math.PI});
  assert.equal(gesture(r,5125),false);
  r.finish(5500);
  assert.deepEqual(r.clip('b',1).events,[]);
  assert.equal(r.snapshot('a').result.simulatedViews,0);
});

test('post-action anomaly is optional, recorded with an actual subject and requires a sustained shot',()=>{
  const r=create({findWitness:()=>[.8,0,-5]});
  cast(r,24000);
  r.command('a','record',24000);
  for(let t=125;t<=4500;t+=125) {
    cast(r,24000+t);
    if(t===500) assert.ok(gesture(r,24000+t));
  }
  assert.equal(r.snapshot('a').clips.length,0);
  r.finish(28600);
  const clip=r.clip('b',1);
  assert.deepEqual(clip.events.map(e=>e.kind),['comedy','creature']);
  assert.equal(clip.score,7);
  assert.deepEqual(clip.events.map(e=>e.id),['1:1:1','1:1:2']);
  assert.equal(sampleOperatorsClip(clip,2000).witness,undefined);
  assert.ok(sampleOperatorsClip(clip,4000).witness);
  assert.equal(r.snapshot('b').result.targetReached,false,'two subjects still need two angles');
  assert.equal(r.snapshot('b').assignment.angles,1);
  assert.equal(clip.manifest,map.version);
  const cut=create({findWitness:()=>[.8,0,-5]});
  cast(cut,24000); cut.command('a','record',24000);
  for(let t=125;t<=4000;t+=125) {
    cast(cut,t+24000,{yaw:t>3250 ? Math.PI : 0});
    if(t===500) gesture(cut,t+24000);
  }
  cut.finish(28100);
  assert.equal(cut.clip('a',1).events.at(-1).reason,'short');
  assert.equal(cut.snapshot('b').result.targetReached,false);
});

test('shot ledger credits supported landing, prevents position/emote farming across restore, explains takes',()=>{
  const r=create();
  cast(r,0); r.command('a','record',0);
  for(let t=125;t<=1000;t+=125) {
    cast(r,t);
    if (t===375) assert.ok(gesture(r,t));
  }
  r.command('a','stop',1000);
  assert.deepEqual(r.snapshot('a').assignment.kinds,['comedy']);
  const archive=r.checkpoint();
  assert.throws(()=>create({archive,assignment:{...assignment,manifest:'x'}}));
  assert.throws(()=>createOperatorsRound(['a','b'],0,{archive}));
  const restored=create({archive});
  cast(restored,3500,{x:1}); restored.command('a','claim',3500);
  restored.command('a','record',3500);
  for(let t=3625;t<=5875;t+=125) {
    cast(restored,t,{x:1,up:t>=4750 && t<5125 ? .4 : 0});
    if(t===3875) assert.ok(gesture(restored,t,1,'clap'));
    if(t===5125) assert.ok(restored.signal('stunt',[1,1.2,-2.2],t,undefined,'b'));
  }
  restored.finish(6000);
  const stats=restored.snapshot('a');
  assert.deepEqual(stats.assignment.kinds,['comedy','stunt']);
  assert.equal(stats.result.repeatedEvents,1);
  assert.equal(stats.result.targetReached,false,'one camera angle despite a jump');
  assert.equal(stats.assignment.angles,1);
  assert.equal(stats.result.simulatedViews,500);
  assert.deepEqual(stats.clips[1].notes,{points:[['stunt',2]],reasons:['repeat']});
  assert.ok(!JSON.stringify(stats.clips).includes('position'));
  assert.equal(restored.clip('a',2).events[1].id,'1:2:2');
});

test('room: opt-in round, real pose arcs, private seats, host control, restore and clean rematch',()=>{
  const arena={nodes:[0,1,2,3].map(i=>({position:new Vector3(0,0,-2*i)})),contains:()=>true};
  const hit=(p,d,r)=>d.y===-1 && p.y<r ? {point:new Vector3(p.x,0,p.z)} : null;
  const rules=createSchoolOperatorsRoomRules({arena,hit,map,interactions:{doors:[]},operatorsAssignment:true});
  const a={id:'a',socket:true,operatorsAssignment:true},b={id:'b',socket:true,operatorsAssignment:true};
  const c={id:'c',socket:null,operatorsAssignment:true};
  const room={owner:'a',players:new Map([['a',a],['b',b],['c',c]]),game:rules.create(),broadcast(){}};
  const snap=(p,time)=>rules.snapshotFor(room,p,{players:[a,b],game:{}},time).game;
  const cmd=(player,type,t,data={})=>rules.command(room,player,{type,round:room.game.round,...data},t);
  const pose=(p,t,up=0)=>{
    const next=[0,up,p===a?0:-2,0];
    assert.ok(rules.acceptPose(room,p,next,t,{pitch:-.12}));
    Object.assign(p,{pose:next,poseAt:t,cameraPitch:-.12,body:up ? 2 : 0});
    rules.poseAccepted(room,p,t);
  };
  assert.ok(cmd(a,'start',0));
  assert.equal(rules.rejoinAllowed(room,{}),false);
  assert.equal(rules.rejoinAllowed(room,{operatorsAssignment:true},a),true);
  assert.equal(rules.rejoinAllowed(room,{operatorsAssignment:true},c),false,'lobby-only slot cannot join mid-take');
  pose(a,0);pose(b,0);
  assert.ok(cmd(a,'operators-record',0));
  for(let t=125;t<=2250;t+=125) {
    pose(a,t);pose(b,t,t>=1125&&t<1500?.42:0);rules.tick(room,t);
    if(t===500) assert.ok(cmd(b,'emote',t,{emote:'wave'}));
  }
  assert.ok(cmd(a,'operators-stop',2300));
  assert.ok(cmd(a,'operators-offer',2350,{target:'b'}));
  assert.ok(cmd(b,'operators-accept',2400));
  assert.equal(snap(a,2400).operators.holder,'b');
  rules.disconnected(room,b,2420);
  assert.equal(snap(a,2420).operators.holder,'a');
  assert.equal(cmd(b,'operators-review',2450),false);
  assert.ok(cmd(a,'operators-review',2500));
  const state=snap(a,2500);
  assert.equal(state.operators.result.targetReached,false,'handoff without actually filming is not an angle');
  assert.deepEqual(state.operators.assignment.kinds,['comedy','stunt']);
  assert.notEqual(state.screeningSeat,snap(b,2500).screeningSeat);
  assert.ok(map.operatorsReview.seats.some(s=>s.id===state.screeningSeat));
  assert.ok(cmd(b,'operators-play',2600,{clip:1}));
  const saved=structuredClone(rules.checkpointGame(room));
  room.game=saved;
  assert.ok(rules.restoreGame(room,2750));
  assert.deepEqual(snap(a,2750).operators.view,snap(b,2750).operators.view);
  assert.ok(cmd(a,'operators-rematch',3000));
  assert.equal(snap(a,3000).screeningSeat,undefined);
  assert.equal(snap(a,3000).operators.takeCount,0);
  assert.notEqual(snap(a,3000).operators.assignment.featured,state.operators.assignment.featured);
  assert.equal(cmd(a,'operators-review',3100,{round:1}),false);
});

const current = JSON.parse(await readFile(new URL('../dist/room-305/school-v108.json', import.meta.url)));
const offer = {operatorsAssignment:true, ownerEpoch:true, commandAcks:true};
function openPremiere(guestOptions) {
  assert.equal(current.version, v108RoomMap);
  const arena = {nodes:[0,1,2,3].map(i=>({position:new Vector3(0,0,-i)})),contains:()=>true};
  const rules = createSchoolOperatorsRoomRules({arena,hit:()=>null,interactions:{doors:[]},map:current,operatorsAssignment:true});
  const hub = createRoomHub({mapVersion:current.version,modes:{operators:rules},now:()=>1000});
  function enter(options) {
    const frames = [];
    const socket = {readyState:1,bufferedAmount:0,send:data=>frames.push(JSON.parse(data)),close() {this.readyState=3;}};
    hub.receive(socket,{type:'enter',version:current.version,...options});
    return {socket,first:frames[0],frames};
  }
  const host = enter({mode:'operators',...offer,public:true});
  const {code,ownerEpoch} = host.first;
  const guest = enter({code,...guestOptions});
  const start = () => hub.receive(host.socket,{type:'start',seq:1,round:0,ownerEpoch});
  return {hub,host,guest,code,enter,start,room:hub.rooms.get(code)};
}

test('v108 negotiates filming and screening with both peers, including a returning guest', () => {
  const {hub,host,guest,code,enter,start,room} = openPremiere(offer);
  assert.equal(room.public,false);
  start();
  assert.equal(host.frames.at(-1).accepted,true);
  assert.equal(room.game.operatorsWave4,true);
  const {ticket,id} = guest.first;
  hub.drop(guest.socket);
  assert.equal(enter({code,ticket,...offer,commandAcks:false}).first.error,'room-version');
  assert.equal(enter({code,ticket,...offer}).first.id,id);
  const saved = hub.checkpoint(code);
  assert.equal(saved.game.operatorsArchive.assignment.manifest,current.version);
});

test('an older guest can play a full classic match, including after switching devices in the lobby', () => {
  for (const missing of Object.keys(offer)) {
    const {guest,code,enter,start,room,hub} = openPremiere(offer);
    hub.drop(guest.socket);
    const old = enter({code,ticket:guest.first.ticket,...offer,[missing]:false});
    assert.equal(old.first.id,guest.first.id);
    start();
    assert.equal(room.game.phase,'filming');
    assert.equal(room.game.operatorsWave4,undefined);
  }
});
