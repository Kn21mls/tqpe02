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
import {createArenaRoomRules} from '../room-arena.js';
import {createRoomHub} from '../room-hub.js';
import {createLobbyMimic} from '../room-mimic.js';
import {compactSnapshots,createSnapshotReader,poseCrouched} from '../room-snapshots.js';
import {mimicDelayMs,mimicDurationMs} from '../mimic-cue.js';

const map = JSON.parse(await readFile(new URL('../dist/school-map.json', import.meta.url)));
const asset = path => readFile(new URL('../dist/' + path, import.meta.url));
const yawToward = (a,b) => Math.atan2(a[0]-b[0], a[2]-b[2]);

test('real GLB + localhost sockets deliver a stationary crouch only to its eligible witness', {timeout:30000}, async t => {
  const {meshes,hit}=await loadMapCollision(await asset(map.geometry.url),{extended:true});
  const arena=readArenaNavigation(JSON.parse(await asset(navigationURL(map))),map,createArenaRaycast(meshes));
  const layout=readSchoolInteractions(JSON.parse(await asset(schoolInteractionsURL(map))),map);
  const interactions=createSchoolInteractions(layout,hit);
  let now=1000;
  const rules=createArenaRoomRules('chaos',arena,hit,layout,{playtestMimic:true,mimicRandom:()=>0});
  const hub=createRoomHub({mapVersion:map.version,modes:{chaos:rules},now:()=>now});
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
    send('enter',{mode:'chaos',name:'WitnessFixture',version:map.version,code,format:compactSnapshots});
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
  const preflight=(from,to)=>{
    const mimic=createLobbyMimic({arena,hit,visible:interactions.visible,covered:interactions.ownCover,random:()=>0});
    const w={id:'a1',socket:{},pose:[...from,yawToward(from,to)]};
    const s={id:'ab',socket:{},pose:[...to,0],poseAt:50000};
    const room={game:{phase:'wait',caught:new Set()},players:new Map([[w.id,w],[s.id,s]])};
    mimic.tick(room,1000);mimic.tick(room,50000);
    for (let n=1;n<=3;n++) {
      s.poseAt=50000+n*120;
      s.body=poseCrouched;
      mimic.tick(room,s.poseAt);
    }
    return mimic.view(room,w,50360)?.action==='crouch';
  };
  const spectator = wSpawn.slice(0,3);
  const candidate = queue.find(node=>{
    const point=node.position.toArray(), distance=Math.hypot(point[0]-wSpawn[0],point[2]-wSpawn[2]);
    return routes.get(node).length <= 35 && distance>2.0 && distance<6 &&
      Math.abs(point[1]-wSpawn[1])<.3 && preflight(spectator,point);
  });
  assert.ok(candidate,'The shipped atrium must contain a witnessed crouch and a safe replay node');
  const candidatePoint=candidate.position.toArray();
  witness.send('pose',{pose:[...spectator,yawToward(spectator,candidatePoint)]});
  source.send('pose',{pose:sSpawn});
  await witness.ping();await source.ping();
  for (const node of routes.get(candidate)) {
    now+=170;
    source.send('pose',{pose:[...node.position,0]});
    await source.ping();
  }
  now+=mimicDelayMs + 600;
  source.send('pose',{pose:[...candidatePoint,0]});
  await source.ping();await witness.ping();
  assert.deepEqual(source.current.players.find(p=>p.id===source.welcome.id)?.pose.slice(0,3),
    candidatePoint.map(value=>Math.round(value*1000)/1000));
  for (let n=1;n<=3;n++) {
    now+=120;
    source.send('pose',{pose:[...candidatePoint,0],body:poseCrouched});
    await source.ping();
  }
  await witness.ping();
  const cue = witness.current.game.mimic;
  assert.equal(cue?.action,'crouch');
  assert.equal(source.current.game.mimic,undefined,'source sees no double');
  assert.deepEqual(Object.keys(cue).sort(),['action','appearance','pose','until']);
  assert.ok(arena.contains(cue.pose[0],cue.pose[2],cue.pose[1]));
  assert.ok(Math.hypot(cue.pose[0]-candidatePoint[0],cue.pose[2]-candidatePoint[2])>1.2);
  assert.equal(witness.current.players.length,2);
  now+=mimicDurationMs+500;
  await witness.ping();
  assert.equal(witness.current.game.mimic,undefined);
});
