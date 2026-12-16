import {strict as assert} from 'node:assert';
import test from 'node:test';
import * as T from 'three';
import {createArenaRoomRules} from '../room-arena.js';
import {deliveryCrates} from '../chaos-delivery.js';
import {createCircuitRing, circuitPrompt, circuitLabel, circuitStart} from '../chaos-circuit-hud.js';

// Exercise the real mode entry points and room item authority; synthetic court
// is flat except for the optional closed divider and the outer floor edge.
function fixture(code = 'AAAABCDE01', count = 2) {
  let time = 0, wall = false;
  const hit = (p,d,range) => {
    const ground = d.y < 0 ? -p.y/d.y : Infinity;
    const divider = wall && d.x !== 0 ? (5-p.x)/d.x : Infinity;
    const distance = Math.min(divider > 0 ? divider : Infinity, ground);
    if (distance >= 0 && distance <= range) return {distance, point:p.clone().addScaledVector(d,distance)};
    return null;
  };
  const nodes = Array.from({length:12},(_,n) => ({position:new T.Vector3(0,0,n)}));
  const arena = {nodes,hunterStart:nodes[0],taskNodes:nodes.slice(0,3),contains:(x,z)=>Math.abs(x)<13 && Math.abs(z)<13};
  const rules = createArenaRoomRules('chaos',arena,hit,{doors:[],covers:[]},{playtestCircuit:true});
  const game = rules.create();
  const peers = Array.from({length:count},(_,i)=>({id:'peer'+i, socket:{}, chaosDelivery:true,
    chaosCircuit:true,bodyShove:true,commandAcks:true,ownerEpoch:true}));
  const room = {game,code,owner:peers[0].id,players:new Map(peers.map(p=>[p.id,p])),broadcast(){}};
  function tick(ms=50) { time += ms; rules.tick(room,time); }
  const send = (p,type,data={}) => rules.command(room,p,{type,round:game.round,...data},time);
  const view = p=>rules.snapshotFor(room,p,{serverTime:time,players:peers,game:rules.snapshot(room,time)}).game;
  function start() {
    assert.equal(send(peers[0],'start'),true);
    for (const p of peers) assert.equal(send(p,'ready'),true);
    tick();
    assert.equal(game.phase,'prep');
    tick(3000);
    assert.equal(game.phase,'round');
  }
  function walk(p,x,z) {
    const [u,,v] = p.pose;
    const steps = Math.max(1,Math.ceil(Math.hypot(x-u,z-v)/.7));
    for (let i=1; i<=steps; i++) {
      tick(185);
      const pose = [u+(x-u)*i/steps,0,v+(z-v)*i/steps,-Math.PI/2];
      assert.equal(rules.acceptPose(room,p,pose,time),true);
      p.pose = pose;
      p.poseAt = time;
    }
  }
  function cargo(p,action,xyz,options={}) {
    const [,,z] = view(p).chaosCircuit.goal;
    return send(p,'item',{id:z<0 ? deliveryCrates.blue : deliveryCrates.red,
      lap:game.chaosCircuit.lap, action,pose:[...xyz,0,0,0,1],...options});
  }
  function pickup(p) {
    const [,,z] = view(p).chaosCircuit.goal;
    walk(p,1.5,z);
    assert.ok(cargo(p,'grab',[2.5,.16,z]));
    tick(100);
    assert.ok(cargo(p,'hold',[2.5,.65,z]));
    tick(100);
    assert.ok(cargo(p,'hold',[2.6,1.5,z]));
    return z;
  }
  return {rules,game,room,peers,tick,view,start,walk,cargo,pickup,send,
    wall:()=>{wall=true;},now:()=>time,delay:ms=>{time+=ms;}};
}

test('Two neutral cargo legs: race, reset, late packet, real gravity, result and rematch',()=>{
  const f=fixture(), {game,peers:[a,b],start,tick,send,cargo,pickup,walk,view}=f;
  start();
  const first=view(a);
  assert.equal(first.chaosCircuit.kind,'intercept');
  assert.equal(first.panels,0);
  assert.equal(Math.abs(first.spawn[2]),Math.abs(view(b).spawn[2]));
  assert.equal(first.spawn[0],view(b).spawn[0]);
  assert.equal(send(a,'panel',{index:0}),false);
  const z=pickup(a);
  assert.equal(cargo(b,'grab',[2.5,.16,z]),false);
  for (const x of [2,2.5,3,3.5,4,4.5,5,5.5]) {
    walk(a,x,z);
    assert.ok(cargo(a,'hold',[x+1.15,1.5,z]));
  }
  assert.ok(cargo(a,'drop',[6.65,1.5,z]));
  assert.equal(cargo(a,'drop',[6.65,1.5,z]),false);
  assert.equal(game.blue,1);
  assert.equal(first.red,0);
  assert.equal(view(a).chaosCircuit.points,1);
  assert.equal(view(b).chaosCircuit.points,0);
  pickup(a);
  tick(game.until-f.now());
  assert.equal(game.phase,'round');
  assert.equal(view(a).chaosCircuit.lap,2);
  assert.equal(view(a).chaosCircuit.kind,'toss');
  assert.equal(view(a).itemReset,first.itemReset+1);
  assert.ok(view(a).items.every(i=>i.owner===null && i.state==='idle'));
  assert.equal(cargo(a,'grab',[2.5,.16,-z],{lap:1}),false);
  const t=pickup(b);
  walk(b,2,t); assert.ok(cargo(b,'hold',[3.15,1.5,t]));
  walk(b,2.5,t); assert.ok(cargo(b,'hold',[3.65,1.6,t]));
  assert.ok(cargo(b,'throw',[3.65,1.6,t],{velocity:[5.625,0,0]}));
  assert.equal(game.red,0);
  for(let i=0;i<15;i++) tick();
  assert.equal(game.red,2);
  assert.equal(view(b).chaosCircuit.points,2);
  tick(game.until-f.now());
  assert.equal(game.phase,'final');
  assert.equal(game.winner,'red');
  assert.equal(view(a).items,undefined);
  start();
  assert.equal(game.round,2);
  assert.equal(game.blue+game.red,0);
  assert.equal(view(b).chaosCircuit.points,0);
  assert.notDeepEqual(view(a).chaosCircuit.goal,first.chaosCircuit.goal);
  assert.equal(cargo(a,'grab',[2.5,.16,t],{round:1}),false);
});

test('Throw score needs true flight, valid clearance, ownership, range and a live clock',()=>{
  for (const issue of ['short','wall','miss','speed']) {
    const f=fixture('AAAABCDE00'), {game,peers:[a],start,tick,cargo,pickup,walk,view}=f;
    start();
    assert.equal(view(a).chaosCircuit.kind,'toss');
    const z=pickup(a);
    if (issue==='wall') f.wall();
    if (issue==='short') {
      for(let x=2;x<=4.5;x+=.5) {walk(a,x,z);assert.ok(cargo(a,'hold',[x+1.15,1.5,z]));}
      assert.ok(cargo(a,'throw',[5.65,1.5,z],{velocity:[2.5,0,0]}));
    } else {
      const v=issue==='speed'?7.5:issue==='miss'?2:7;
      assert.equal(cargo(a,'throw',[2.6,1.5,z],{velocity:[v,0,0]}),issue!=='speed');
    }
    for(let i=0;i<17;i++)tick();
    assert.equal(game.blue+game.red,0,issue);
  }
  const f=fixture('AAAABCDE00'), p=f.peers[0];
  f.start();
  f.tick(f.game.until-f.now()-1750);
  const z=f.pickup(p);
  f.delay(f.game.until-f.now()-50);
  assert.ok(f.cargo(p,'throw',[2.6,1.5,z],{velocity:[7,0,0]}));
  f.tick(51);
  for(let i=0;i<15;i++) f.tick();
  assert.equal(f.game.blue+f.game.red,0);
});

test('Hold lease, authority drop on disconnect, side rotation and smaller team rule',()=>{
  const f=fixture('AAAABCDE01',3),{game,peers:[a,b,c],view,start,tick,pickup,cargo}=f;
  start();
  assert.equal(view(b).chaosCircuit.soloBonus,true);
  assert.equal(view(a).team,view(c).team);
  const z=pickup(a);
  assert.equal(view(a).chaosCircuit.lease,12);
  tick(11000);
  assert.ok(cargo(a,'grab',[2.6,1.5,z]));
  assert.equal(view(a).chaosCircuit.lease,1);
  tick(1001);
  assert.ok(view(a).items.every(p=>p.owner===null));
  pickup(a);
  f.rules.disconnected(f.room,a,f.now());
  assert.ok(view(b).items.every(p=>p.owner===null));
  tick(90000);
  start();
  assert.notEqual(view(a).team,view(c).team);
  assert.equal(view(c).chaosCircuit.soloBonus,true);
});

test('A quick teammate hand-off earns one assist, not a duplicate goal',()=>{
  const f=fixture('AAAABCDE01',4),{peers:[a,,c],view,start,cargo,pickup,walk}=f;
  start();
  const z=pickup(a);
  for(let x=2;x<=3;x+=.5){walk(a,x,z);assert.ok(cargo(a,'hold',[x+1,1.5,z]));}
  assert.ok(cargo(a,'drop',[4,1.5,z]));
  walk(c,3.2,z);
  assert.ok(cargo(c,'grab',[4,1.5,z]));
  for(let x=3.5;x<=5.5;x+=.5){walk(c,x,z);assert.ok(cargo(c,'hold',[x+1,1.5,z]));}
  assert.ok(cargo(c,'drop',[6.5,1.5,z]));
  assert.equal(view(a).chaosCircuit.assists,1);
  assert.equal(view(c).chaosCircuit.points,2);
  assert.equal(view(a).blue,2);
});

test('Twelve distinct seats; a socket change frees a crate without changing teams or handicaps',()=>{
  const full = fixture('AAAABCDE01',12);
  full.start();
  assert.equal(new Set(full.peers.map(p=>full.view(p).spawn.join(','))).size,12);
  const f = fixture('AAAABCDE01',4), [a,b,c,d] = f.peers;
  f.start();
  f.pickup(a);
  assert.equal(f.rules.rejoinAllowed(f.room,{chaosDelivery:true},a),false);
  assert.equal(f.rules.rejoinAllowed(f.room,a,a),true);
  f.rules.attached(f.room,a,f.now());
  assert.ok(f.view(b).items.every(p=>p.owner===null));
  f.rules.disconnected(f.room,c,f.now());
  assert.equal(f.view(a).chaosCircuit.soloBonus,undefined);
  f.rules.removed(f.room,c);
  assert.equal(f.view(a).chaosCircuit.soloBonus,true);
  f.rules.removed(f.room,d);
  assert.equal(f.view(a).chaosCircuit.soloBonus,undefined);
  assert.notEqual(f.view(a).team,f.view(b).team);
});

test('Ring is one ordinary visible mesh; touch and keyboard goals are bilingual',()=>{
  const scene = new T.Scene(),ring = createCircuitRing(T,scene);
  const f=fixture('AAAABCDE00'),p=f.peers[0];
  f.start();
  const game = f.view(p);
  ring.show(game.chaosCircuit);
  assert.equal(scene.children.length,1);
  assert.equal(scene.children[0].material.depthTest,true);
  assert.match(circuitLabel(game.chaosCircuit,'en'),/1\/2 · Toss/);
  assert.match(circuitStart(game.chaosCircuit,'ru'),/Брось/);
  const opts={game,held:{name:game.items[0].id},position:new T.Vector3(),yaw:0,say:(_,en)=>en};
  assert.equal(circuitPrompt({...opts,touch:false}).key,'LMB');
  assert.equal(circuitPrompt({...opts,touch:true}).key,'');
  game.items.push({id:'ball'});
  assert.equal(circuitPrompt({...opts,held:{name:'ball'}}).action,'Choose a trial crate');
  assert.equal(circuitPrompt({...opts,held:{name:'chaos-crate:fake'}}).action,'Choose a trial crate');
  ring.dispose();
  assert.equal(scene.children.length,0);
});
