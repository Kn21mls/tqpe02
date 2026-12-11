import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Vector3} from 'three';
import {chaosBag} from '../chaos-delivery.js';
import {advanceStairCourse, clearStairEdge, findChaosStairs} from '../chaos-stairs.js';
import {createRoomHub} from '../room-hub.js';
import {createArenaRoomRules} from '../room-arena.js';
import {loadMapCollision} from '../tools/check_map_geometry.js';
import {navigationURL, readArenaNavigation} from '../arena-navigation.js';

const json=async path=>JSON.parse(await readFile(new URL('../dist/'+path,import.meta.url)));
test('stairs opt in only after three established disciplines and rotate in four-game seeded bags',()=>{
  let previous;
  const kinds=Array.from({length:16},(_,i)=>(previous=chaosBag('ABCDEF0123',i+1,previous,true,true)).kind);
  assert.deepEqual(kinds.slice(0,4),['classic','relay','delivery','stairs']);
  for(let i=4;i<kinds.length;i+=4){
    assert.equal(new Set(kinds.slice(i,i+4)).size,4);
    assert.notEqual(kinds[i-1],kinds[i]);
  }
  let classic;
  assert.ok(Array.from({length:13},(_,i)=>(classic=chaosBag('ABCDEF0123',i+1,classic,true)).kind).every(k=>k!=='stairs'));
});

test('the real school stairway routes around its railing and only ordered, supported checkpoints count',async()=>{
  const map=await json('school-map.json');
  const data=await json(navigationURL(map));
  const {hit}=await loadMapCollision(await readFile(new URL('../dist/'+map.geometry.url,import.meta.url)),{extended:true});
  const arena=readArenaNavigation(data,map,hit);
  const grand=findChaosStairs({...arena,route:(start,finish)=>arena.route(start,finish)},hit);
  assert.ok(grand,'derived from the actual shipped GLB and navigation');
  assert.equal(grand.gates.length,5);
  assert.ok(grand.nodes.length>=20 && grand.nodes.length<=22);
  assert.ok(grand.gates[0][1]-grand.gates.at(-1)[1]>3.5);
  for(let i=1;i<grand.nodes.length;i++){
    const a=new Vector3(...grand.nodes[i-1]),b=new Vector3(...grand.nodes[i]);
    assert.equal(clearStairEdge(hit,a,b),true);
    assert.equal(clearStairEdge(hit,b,a),true);
  }
  assert.equal(findChaosStairs(arena,(p,d,r)=>d.y===-1?hit(p,d,r):{distance:.04}),null);
  const [x,y,z]=grand.gates[0];
  assert.deepEqual(advanceStairCourse(grand.gates,0,[x,y+.5,z],y),{step:0,complete:false});
  assert.deepEqual(advanceStairCourse(grand.gates,0,grand.gates.at(-1),grand.gates.at(-1)[1]),{step:0,complete:false});
  let step=0, points=0;
  for (const pose of grand.nodes) {
    const advance=advanceStairCourse(grand.gates,step,pose,pose[1]);
    step=advance.step;
    points+=Number(advance.complete);
  }
  assert.equal(points,1);
  assert.equal(step,0);
  assert.deepEqual(advanceStairCourse(grand.gates,step,grand.gates.at(-1),grand.gates.at(-1)[1]),{step:0,complete:false});
  let clock=1000;
  const hub=createRoomHub({mapVersion:map.version,now:()=>clock,modes:{chaos:createArenaRoomRules('chaos',arena,hit)}});
  function join(code, ticket, stairSupport = true){
    const frames=[], socket={readyState:1,bufferedAmount:0,send:m=>frames.push(JSON.parse(m)),close(){}};
    const send=(type,fields={})=>hub.receive(socket,{type,...fields});
    send('enter',{mode:'chaos',version:map.version,code,ticket,chaosDelivery:true,...(stairSupport ? {chaosStairs:true} : {})});
    const welcome=frames[0];
    return {send,welcome,get snap(){return frames.findLast(f=>f.type==='snapshot');}};
  }
  const tick=ms=>{clock+=ms;hub.tick();};
  const a=join(), b=join(a.welcome.code);
  for (let round=1;round<=4;round++){
    a.send('start');
    a.send('ready',{round}); b.send('ready',{round});
    tick(50); tick(3100);
    assert.equal(a.snap.game.phase,'round');
    if(round<4){assert.equal(a.snap.game.chaosStairs,undefined);tick(60_000);}
  }
  assert.deepEqual(a.snap.game.chaosStairs,grand.gates);
  const legacy = join(a.welcome.code, a.welcome.ticket, false);
  assert.equal(legacy.welcome.error, 'room-in-progress', 'a stale cached client must not take the active stair slot');
  const expectedStart=arena.nearestNode(new Vector3(...grand.nodes[0]));
  const path=[...arena.route(arena.first,expectedStart).map(node=>node.position.toArray()), ...grand.nodes];
  for (const position of path) {
    tick(200);
    a.send('pose',{pose:[...position,0]});
    tick(50);
    const pose=a.snap.players.find(p=>p.id===a.welcome.id).pose;
    assert.ok(Math.hypot(...pose.slice(0,3).map((v,i)=>v-position[i]))<.002,JSON.stringify({position,pose}));
  }
  assert.equal(a.snap.game.blue,1);
  assert.equal(b.snap.game.blue,1);
  assert.equal(b.snap.game.chaosStairStep,0);
  assert.equal(a.snap.game.chaosStairStep,0);
  tick(60_000);
  assert.equal(a.snap.game.winner,'blue');
  assert.equal(join(a.welcome.code, a.welcome.ticket, false).welcome.id, a.welcome.id,
    'the same cached client may return after the stair trial ends');

});
