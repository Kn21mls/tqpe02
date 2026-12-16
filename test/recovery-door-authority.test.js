import assert from 'node:assert/strict';
import test from 'node:test';
import {Matrix4, Vector3} from 'three';
import {createSchoolInteractions} from '../room-school.js';
import {createArenaRoomRules} from '../room-arena.js';
import {createSchoolOperatorsRoomRules} from '../room-operators-school.js';
import {createRoomHub} from '../room-hub.js';

const gate = {key:'door', center:[.65,1,0], min:[0,0,-.02], max:[1.3,2,.02],
  matrix:new Matrix4().toArray()};
const front = (x,z) => [x,0,z,0];
const toggler = {id:'a', pose:front(.63,1.5), socket:{}};

test('a paired close uses the signed open pose of both leaves and commits atomically', () => {
  // A diagonal pair: the second leaf points back towards the first one.
  const rotation = Math.PI / 4;
  const pair = ['a','b'].map((key,i) => {
    const matrix = new Matrix4().makeRotationY(rotation + i*Math.PI)
      .setPosition(new Vector3(i*2.6,0,0).applyAxisAngle(new Vector3(0,1,0),rotation));
    return {...gate, key, pair:i?'a':'b', matrix:matrix.toArray(),
      center:new Vector3(...gate.center).applyMatrix4(matrix).toArray()};
  });
  const toWorld = (i,x,z) => [...new Vector3(x,0,z).applyMatrix4(new Matrix4().fromArray(pair[i].matrix)).toArray(),0];
  for (const side of [-1,1]) {
    const school=createSchoolInteractions({doors:pair},()=>null);
    const game = {items:new Map()}, actor = {...toggler, pose:toWorld(0,.62,1.1*side)};
    const peer = {id:'b',pose:toWorld(1,.67,.67*side),socket:{}};
    const players = new Map([[actor.id,actor],[peer.id,peer]]);
    const toggle = (key,s,t) => school.command(game,actor,{type:'door',key,side:s},t,true,players);
    assert.equal(toggle('a',side,1000),false,'peer between endpoints blocks both leaves');
    assert.deepEqual(school.snapshot(game),{doorsOpen:[],schoolRevision:0});
    peer.pose[1] = 3.5;
    assert.equal(toggle('a',side,1250),true,'a peer upstairs does not block it');
    const opened={doorsOpen:[['a',side],['b',-side]],schoolRevision:1};
    assert.deepEqual(school.snapshot(game),opened);
    peer.pose[1]=0;
    assert.equal(toggle('b',side,1500),false,'sign in close request cannot bypass peer sweep');
    assert.deepEqual(school.snapshot(game),opened);
    const prop = {id:'chair_wood#1',state:'idle',p:peer.pose.slice(0,3)};
    game.items.set(prop.id,prop);
    peer.socket=null;
    assert.equal(toggle('a',-side,1750),false,'new chair in sister arc blocks closing');
    prop.state='push';
    assert.equal(toggle('b',side,2000),false);
    assert.deepEqual(school.snapshot(game),opened);
    prop.p[1]=3;
    assert.equal(toggle('a',-side,2250),true,'a stale disconnected pose does not block');
    assert.deepEqual(school.snapshot(game),{doorsOpen:[],schoolRevision:2});
  }
});

test('a shoulder can separate from a latch, but not swing into the body or reveal hidden poses', () => {
  const school=createSchoolInteractions({doors:[gate]},()=>null);
  const actor={...toggler,pose:front(.63,.285)};
  const other={id:'b',pose:front(.5,-.4),socket:{}};
  const players=new Map([[actor.id,actor],[other.id,other]]);
  const game={caught:new Set()};
  school.reset(game);
  const toggle = (side,t) => school.command(game,actor,{type:'door',key:'door',side},t,true,players);
  assert.equal(toggle(-1,1000),false,'the starting shoulder is in the way');
  assert.equal(toggle(1,1250),false,'peer in front');
  game.school.hiding.set(other.id,'desk');
  assert.equal(toggle(1,1500),true,'hidden entry pose is not a blocking body');
  assert.equal(toggle(-1,1750),false,'shoulder at closed destination');
  actor.pose=front(.55,1);
  game.school.hiding.clear();
  game.fallen=new Map([[other.id,{feet:other.pose.slice(0,3)}]]);
  other.pose=front(.3,1);
  assert.equal(toggle(-1,2000),false,'the authoritative fallen pose blocks');
  game.caught.add(other.id);
  assert.equal(toggle(-1,2250),true,'caught players are not solid');
});

function setup(mode) {
  const nodes = [[.5,0,.05],[.5,0,-1],[.5,0,2],[.5,0,3.5]].map(p=>({position:new Vector3(...p)}));
  const arena={nodes, hunterStart:nodes[2],taskNodes:nodes.slice(1),contains:()=>true};
  const hit = (o,d,range) => {
    if (d.y===-1 && o.y<=range) return {point:new Vector3(o.x,0,o.z),distance:o.y};
    const distance = -o.z/d.z;
    if (distance>0 && distance<=range) return {point:o.clone().addScaledVector(d,distance),distance};
  };
  const interactions={doors:[gate]};
  const rules=mode==='operators'?createSchoolOperatorsRoomRules({arena,hit,interactions})
    :createArenaRoomRules(mode,arena,hit,interactions);
  let t=1000;
  const version='c'.repeat(64);
  const hub=createRoomHub({mapVersion:version,modes:{[mode]:rules},now:()=>t});
  function peer(code) {
    const out=[];
    const socket={readyState:1,bufferedAmount:0,send:data=>out.push(JSON.parse(data))};
    const send=(type,data={})=>hub.receive(socket,{type,...data});
    send('enter',{mode,code,version,commandAcks:true});
    return {out,send,get snap(){return out.findLast(f=>f.type==='snapshot');}};
  }
  const a=peer(),b=peer(a.out[0].code);
  const tick=()=>{t+=520;hub.tick();};
  tick();
  const pose=(p,value)=>p.send('pose',{pose:value,pitch:0,body:0});
  if (mode==='hunt') {
    a.send('start',{round:0,seq:1,ownerEpoch:a.out[0].ownerEpoch}); tick();
    a.send('ready',{round:1,seq:2}); b.send('ready',{round:1,seq:1}); tick();
  } else {
    pose(a,a.snap.game.lobbySpawn); pose(b,b.snap.game.lobbySpawn); tick();
  }
  return {a,b,tick,pose};
}

for (const mode of ['chaos','seek','operators']) {
  test(mode+' room rejects direct short steps through a closed leaf and admits the same step when open',()=>{
    const {a,b,tick,pose}=setup(mode);
    const x=.5;
    const read=()=>a.snap.players.find(p=>p.id===a.out[0].id).pose[2];
    assert.equal(read(),.05);
    pose(a,front(x,-.05));tick();
    assert.equal(read(),.05,'a short interaction range is not a body clearance exemption');
    b.send('door',{key:'door',side:-1,seq:1,round:0});tick();
    assert.equal(b.out.find(f=>f.seq===1)?.accepted,false,'other player blocks swing');
    pose(a,front(x,.7));tick();
    b.send('door',{key:'door',side:-1,seq:2,round:0});tick();
    assert.equal(b.out.find(f=>f.seq===2)?.accepted,false,'still in the arc');
    pose(a,front(x,1.65));tick();
    b.send('door',{key:'door',side:-1,seq:3,round:0});tick();
    assert.equal(b.out.find(f=>f.seq===3)?.accepted,true);
    assert.deepEqual(a.snap.game.doorsOpen,b.snap.game.doorsOpen);
    pose(a,front(x,.05));tick();
    assert.equal(read(),.05);
    pose(a,front(x,-.05));tick();
    assert.equal(read(),-.05);
  });
}

test('a Hunt student cannot cross a closed leaf in two small prep packets', () => {
  const {a,b,tick,pose} = setup('hunt');
  const read = () => b.snap.players.find(p => p.id === b.out[0].id).pose[2];
  assert.equal(a.snap.game.phase, 'prep');
  assert.equal(read(), -1);
  pose(b,front(.5,-.05)); tick();
  assert.equal(read(), -.05);
  pose(b,front(.5,.05)); tick();
  assert.equal(read(), -.05);
  b.send('door',{key:'door',side:-1,seq:2,round:1}); tick();
  assert.equal(b.out.find(f=>f.seq===2)?.accepted,true);
  assert.deepEqual(a.snap.game.doorsOpen, [['door',-1]]);
  pose(b,front(.5,.05)); tick();
  assert.equal(read(), .05);
});
