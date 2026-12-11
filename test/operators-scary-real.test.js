import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {once} from 'node:events';
import test from 'node:test';
import {WebSocket, WebSocketServer} from 'ws';
import {loadMapCollision} from '../tools/check_map_geometry.js';
import {readSchoolInteractions, schoolInteractionsURL} from '../tools/school-map-cache.js';
import {readArenaNavigation,navigationURL} from '../arena-navigation.js';
import {createArenaRaycast} from '../hunt-arena.js';
import {createSchoolInteractions} from '../room-school.js';
import {createSchoolOperatorsRoomRules} from '../room-operators-school.js';
import {sampleOperatorsClip} from '../operators-round.js';
import {createRoomHub} from '../room-hub.js';
import {createLobbyMimic} from '../room-mimic.js';
import {compactSnapshots,createSnapshotReader} from '../room-snapshots.js';
import {mimicDelayMs,mimicDurationMs} from '../mimic-cue.js';

const map = JSON.parse(await readFile(new URL('../dist/school-map.json', import.meta.url)));
const asset = path => readFile(new URL('../dist/' + path, import.meta.url));
const yawToward = (a,b) => Math.atan2(a[0]-b[0], a[2]-b[2]);

test('real school private Operators awards Scary only for a filmed fictional mimic', {timeout:30000}, async t => {
  const {meshes,hit}=await loadMapCollision(await asset(map.geometry.url),{extended:true});
  const arena=readArenaNavigation(JSON.parse(await asset(navigationURL(map))),map,createArenaRaycast(meshes));
  const layout=readSchoolInteractions(JSON.parse(await asset(schoolInteractionsURL(map))),map);
  const interactions=createSchoolInteractions(layout,hit);
  let now=1000;
  const rules=createSchoolOperatorsRoomRules({arena,hit,interactions:layout,editorial:true,playtestScary:true,mimicRandom:()=>0});
  const hub=createRoomHub({mapVersion:map.version,modes:{operators:rules},now:()=>now});
  const transport = new WebSocketServer({host:'127.0.0.1', port:0});
  t.after(() => {for (const socket of transport.clients) socket.terminate(); transport.close();});
  await once(transport,'listening');
  transport.on('connection',socket=>{
    socket.on('message',raw=>{
      const msg=JSON.parse(raw);
      if (msg.type==='ping') hub.tick(); // enqueue the latest snapshot before replying to the barrier
      hub.receive(socket,msg);
      if (msg.type!=='ping') hub.tick();
    });
    socket.on('close',()=>hub.drop(socket));
  });
  async function peer(code) {
    const frames=[], reader=createSnapshotReader();
    const socket=new WebSocket('ws://127.0.0.1:'+transport.address().port);
    socket.on('message',raw=>{
      const msg=JSON.parse(raw);
      frames.push(msg.type==='snapshot' ? reader(msg) : msg);
    });
    await once(socket,'open');
    const send=(type,payload={})=>socket.send(JSON.stringify({type,...payload}));
    const ping=async()=>{
      const stamp=now;
      const arrived=new Promise(resolve=>{
        const listener=raw=>{
          const frame=JSON.parse(raw);
          if(frame.type==='pong' && frame.time===stamp) {socket.off('message',listener);resolve();}
        };
        socket.on('message',listener);
      });
      send('ping',{time:stamp});
      await arrived;
    };
    send('enter',{mode:'operators',name:'WitnessFixture',version:map.version,code,format:compactSnapshots});
    await ping();
    assert.ok(frames.some(m=>m?.type==='welcome'));
    return {send,ping,frames,welcome:frames.find(m=>m?.type==='welcome'),get current(){return frames.findLast(m=>m?.type==='snapshot');}};
  }
  const witness=await peer();
  const source=await peer(witness.welcome.code);
  now+=600;
  await witness.ping(); await source.ping();
  const wSpawn=witness.current.game.lobbySpawn, sSpawn=source.current.game.lobbySpawn;
  const start=arena.nodes.find(n=>n.position.distanceToSquared({x:sSpawn[0],y:sSpawn[1],z:sSpawn[2]})<1e-8);
  assert.ok(start);
  const routes=new Map([[start,[]]]), queue=[start];
  for (const from of queue) {
    for (const to of from.links) if (!routes.has(to)) {
      routes.set(to,[...routes.get(from),to]);queue.push(to);
    }
  }

  const spectator=wSpawn.slice(0,3);
  const candidate=queue.find(node=>{
    const point=node.position.toArray(),distance=Math.hypot(point[0]-wSpawn[0],point[2]-wSpawn[2]);
    if (routes.get(node).length>35 || distance<=2 || distance>=6 || Math.abs(point[1]-wSpawn[1])>.3) return false;
    // Search only a route/player pose suitable for the existing authored cue;
    // the actual server calls its regular admission + placement below.
    const mimic=createLobbyMimic({arena,hit,visible:interactions.visible,covered:interactions.ownCover,
      phase:'filming',emotesOnly:true,random:()=>0});
    const w={id:'a',socket:{},pose:[...spectator,yawToward(spectator,point)],poseAt:50000};
    const a={id:'b',socket:{},pose:[...point,0],poseAt:50000};
    const room={game:{phase:'filming'},players:new Map([[w.id,w],[a.id,a]])};
    mimic.tick(room,1000);
    mimic.observe(room,a,'wave',50000);
    return !!mimic.view(room,w,50000);
  });
  assert.ok(candidate,'real school room has visible safe placement');
  const point=candidate.position.toArray();
  const observer=[...spectator,yawToward(spectator,point)], actor=[...point,0];
  const pose=(p,pose)=>p.send('pose',{pose,pitch:0,body:0});
  pose(witness,observer);pose(source,sSpawn);
  await witness.ping();await source.ping();
  for (const node of routes.get(candidate)) {
    now+=170;
    pose(source,[...node.position,0]);
    await source.ping();
  }
  witness.send('start');
  await witness.ping();
  now+=mimicDelayMs+600;
  pose(witness,observer);pose(source,actor);
  await witness.ping();await source.ping();
  source.send('emote',{emote:'wave'});
  now+=60;
  await source.ping();await witness.ping();
  const cue=witness.current.game.operatorsApparition;
  assert.equal(cue?.emote,'wave','actual accepted emote rolls a live surveyed mimic');
  assert.equal(source.current.game.operatorsApparition,undefined,'actor has no live witness payload');
  assert.deepEqual(Object.keys(cue).sort(),['appearance','emote','pose','until']);
  assert.ok(arena.contains(cue.pose[0],cue.pose[2],cue.pose[1]));
  const aimed=[...spectator,yawToward(spectator,cue.pose)];
  const away=[...spectator,Math.atan2(-Math.sin(aimed[3]),-Math.cos(aimed[3]))];
  pose(witness,away);pose(source,actor);
  await witness.ping();
  witness.send('operators-record');
  await witness.ping();
  for (const aim of [away,away,aimed,aimed,aimed]) {
    now+=135;
    pose(witness,aim);pose(source,actor);
    await witness.ping();await source.ping();
  }
  witness.send('operators-review');
  await witness.ping();await source.ping();
  now+=620;
  await witness.ping();await source.ping();
  assert.equal(witness.current.game.operatorsApparition,undefined);
  assert.equal(witness.current.game.operators.result.score,35);
  const room=hub.rooms.get(witness.welcome.code);
  assert.deepEqual(rules.metaprogressionResult(room,witness.welcome.id),{round:1,qualifiedClips:1});
  assert.equal(rules.metaprogressionResult(room,source.welcome.id),null,'actor is not the camera operator');
  assert.deepEqual(witness.current.game.operators.result.editing,{counts:{scary:1},bonus:0});
  assert.deepEqual(witness.current.game.operators.result,source.current.game.operators.result);
  assert.equal(witness.current.game.operators.clips[0].frames,undefined,'no private footage in recurring snapshot');
  source.send('operators-clip',{clip:1});
  await source.ping();await witness.ping();
  const clip=source.frames.findLast(e=>e?.action==='operators-clip')?.clip;
  assert.ok(clip);
  assert.equal(witness.frames.some(e=>e?.action==='operators-clip'),false);
  assert.deepEqual(clip.events.map(e=>e.kind),['creature']);
  assert.ok(clip.frames.filter(frame=>frame.apparition).length>=2);
  assert.equal(sampleOperatorsClip(clip,0).apparition,undefined,'off-camera phantom is absent from footage');
  const frame=clip.frames.find(f=>f.apparition);
  assert.deepEqual(sampleOperatorsClip(clip,frame.at).apparition,frame.apparition);
  assert.ok(clip.events[0].at>frame.at,'a single sampled sighting cannot award the creature');
  assert.equal(frame.apparition[5],cue.emote);
  const saved=hub.checkpoint(witness.welcome.code);
  assert.equal(saved.game.mimicTrial,undefined,'live cue/source state is never serialized');
  assert.equal(saved.game.operatorsMimicRolled,true,'only the consumed roll flag survives for this round');
  assert.deepEqual(saved.game.operatorsArchive.clips[0],clip);
});
