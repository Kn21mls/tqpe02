// Protocol-only two-peer loopback check; this is not a rendered/human acceptance run.
// Start with NIS_PLAYTEST_RECOVERY_W4=1 npm run lan -- --rc07 --zones --loopback,
// then pass the exact printed http://127.0.0.1:PORT address. Uses only synthetic private rooms.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import WebSocket from 'ws';
import {v108RoomMap} from '../room-map-version.js';
import {poseAirborne} from '../room-snapshots.js';

const base=new URL(process.argv[2] ?? 'http://127.0.0.1:4710');
assert.equal(base.hostname,'127.0.0.1','loopback only');
assert.equal(base.protocol,'http:');
const fetchJSON=async path=>{
  const response=await fetch(new URL(path,base));
  assert.equal(response.status,200);
  return response.json();
};
const config=await fetchJSON('/room-service.json');
const {mapVersion:version}=await fetchJSON('/api/lan/rooms?capabilities=1');
const premiere=version===v108RoomMap;
if(!premiere) assert.equal(config.operatorsAssignment,true);
const clients=[];
async function until(read, what, limit=8000) {
  const start=Date.now();
  while(Date.now()-start<limit) {
    const result=read();
    if(result) return result;
    await wait(23);
  }
  throw Error(what + ' · ' + clients.map(peer=>[peer.game?.phase,peer.op?.takeCount,peer.error].join('/')).join(' | '));
}
const send=(p,message)=>p.socket.send(JSON.stringify(message));
const own=p=>p.snapshot?.players.find(x=>x.id===p.welcome?.id)?.pose;
const near=(a,b)=>a?.every((v,i)=>Math.abs(v-b[i])<=.002);
async function connect(code,ticket,match=true) {
  const socket=new WebSocket(config.socketURL,{origin:base.origin});
  const p={socket,seq:0,acks:new Map(),clips:[],sent:0};
  clients.push(p);
  socket.on('message',raw=>{
    const frame=JSON.parse(raw);
    if(frame.type==='welcome') p.welcome=frame;
    if(frame.type==='error') p.error=frame.error;
    if(frame.type==='command-ack') p.acks.set(frame.seq,frame.accepted);
    if(frame.type==='event' && frame.action==='operators-clip') p.clips.push(frame.clip);
    if(frame.type==='snapshot') { p.snapshot=frame; p.game=frame.game; p.op=p.game?.operators; }
  });
  await once(socket,'open');
  send(p,{type:'enter',mode:'operators',version,zoneRevision:config.zoneRevision,code,ticket,public:true,
    ...(match && {operatorsAssignment:true,commandAcks:true,ownerEpoch:true})});
  await until(()=>p.welcome || p.error,'room answer');
  return p;
}
async function command(p,type,data={}) {
  const seq=++p.seq;
  send(p,{type,seq,round:p.game.round,ownerEpoch:p.snapshot.ownerEpoch,...data});
  const [accepted]=await until(()=>p.acks.has(seq)&&[p.acks.get(seq)],'ack '+type);
  return accepted;
}
function filmEye(a,b,height=0) {
  const range=Math.hypot(a[0]-b[0],a[2]-b[2]);
  assert.ok(range > .5 && range <= 2.5,'supported, mutually visible handoff two-start scenario');
  const yaw=Math.atan2(a[0]-b[0],a[2]-b[2]);
  return {pose:[a[0],a[1],a[2],yaw],pitch:Math.atan2(b[1]+1.20+height-(a[1]+1.62),range)};
}
function adopt(p) {
  send(p,{type:'pose',pose:p.facing.pose,body:p.facing.body??0,pitch:p.facing.pitch});
  p.sent++;
}
let pulse;
try {
  if (!premiere) assert.equal((await connect(undefined,undefined,false)).error,'room-playtest-version');
  const a=await connect();
  let b=await connect(a.welcome.code);
  await until(()=>a.game?.lobbySpawn && b.game?.lobbySpawn,'actual Operators room spawns');
  const [x,y]=[a.game.lobbySpawn,b.game.lobbySpawn];
  a.facing=filmEye(x,y);
  b.facing=filmEye(y,x);
  pulse=setInterval(()=>[a,b].forEach(p=>{if(p.socket.readyState===WebSocket.OPEN) adopt(p);}),75);
  await until(()=>near(own(a),a.facing.pose) && near(own(b),b.facing.pose),'two accepted normal lens poses');
  assert.deepEqual((await fetchJSON('/api/lan/rooms?mode=operators')).rooms,[],'Operators rooms are always private');
  assert.equal(await command(b,'start'),false);
  assert.equal(await command(a,'start'),true);
  await until(()=>a.op?.holder===a.welcome.id && b.op?.phase==='filming','authoritative phone owner');
  assert.equal(a.op.target.amount,400);
  assert.equal(await command(a,'operators-record'),true);
  await until(()=>a.op?.recording && b.op?.recording,'recording visible to both');
  await wait(820);
  assert.equal(await command(b,'emote',{emote:'clap'}),true);
  await wait(760);
  assert.equal(await command(a,'operators-stop'),true);
  await until(()=>a.op?.takeCount===1 && a.op.assignment.angles===1,'credit one sustained emote angle');
  assert.deepEqual(a.op.assignment.kinds,['comedy']);
  assert.equal(await command(a,'operators-offer',{target:b.welcome.id}),true);
  await until(()=>b.op.handoff?.to===b.welcome.id,'physical handoff request');
  assert.equal(await command(b,'operators-accept'),true);
  await until(()=>a.op.holder===b.welcome.id && b.op.holder===b.welcome.id,'camera transfers after consent');
  b.facing=filmEye(y,x,.48); // frame both the grounded actor and the top of the jump
  await wait(180);
  assert.equal(await command(b,'operators-record'),true);
  await wait(680);
  for(const height of [.14,.28,.43,.38,.24,.12,0]) {
    a.facing={...a.facing,body:height ? poseAirborne : 0,pose:[x[0],x[1]+height,x[2],a.facing.pose[3]]};
    await until(()=>near(own(a),a.facing.pose),'incremental jump sample');
  }
  await wait(760);
  assert.equal(await command(b,'operators-stop'),true);
  await until(()=>b.op?.takeCount===2 && b.op?.assignment?.angles===2,'credit distinct angle and genuine landing');
  assert.deepEqual(new Set(b.op.assignment.kinds),new Set(['comedy','stunt']));
  assert.equal(await command(b,'operators-review'),false);
  assert.equal(await command(a,'operators-review'),true);
  await until(()=>a.op?.result?.targetReached && b.op?.result?.targetReached,'successful shared review');
  assert.equal(a.game.screeningSeat,'seat.305.01');
  assert.equal(b.game.screeningSeat,'seat.305.02');
  assert.deepEqual(a.op.result,b.op.result);
  for(const p of [a,b]) assert.ok(p.snapshot.players.every(peer=>peer.pose===null),'result snapshots conceal live actors');
  assert.equal(await command(a,'operators-play',{clip:2}),true);
  await until(()=>a.op?.view?.clip===2 && b.op?.view?.clip===2,'both screens receive same shared take');
  assert.equal(a.op.view.at,b.op.view.at);
  assert.equal(await command(a,'operators-clip',{clip:2}),true);
  assert.equal(await command(b,'operators-clip',{clip:2}),true);
  await until(()=>a.clips.length && b.clips.length,'two individual receipt requests');
  assert.deepEqual(a.clips[0],b.clips[0]);
  assert.equal(a.clips[0].manifest,version);
  assert.ok(a.clips[0].frames.length <= 193 && a.clips[0].events.some(e=>e.kind==='stunt' && e.original));
  const saved={score:a.op.result.score,views:a.op.result.simulatedViews,frames:a.clips[0].frames.length,at:a.op.view.at};
  const former=b.welcome, priorSeq=b.seq;
  b.socket.terminate();
  const old=await connect(former.code,former.ticket,false);
  assert.equal(old.error,premiere?'room-version':'room-playtest-version');
  b=await connect(former.code,former.ticket);
  b.seq=priorSeq;
  assert.equal(b.welcome.id,former.id);
  b.facing=filmEye(y,x);
  await until(()=>b.op?.view?.clip===2 && b.op?.result?.targetReached,'same peer resumes review');
  assert.equal(b.op.view.at,saved.at);
  assert.equal(b.game.screeningSeat,'seat.305.02');
  assert.equal(await command(b,'operators-rematch'),false);
  assert.equal(await command(a,'operators-rematch'),true);
  await until(()=>[a,b].every(p=>p.game?.round===2 && p.op.phase==='filming'),'clean rematch');
  assert.equal(a.op.takeCount+b.op.takeCount,0);
  assert.equal(a.op.assignment.angles+b.op.assignment.angles,0);
  console.log(JSON.stringify({version,zoned:Boolean(config.zoneRevision),...saved,successfulTakeTypes:['comedy','stunt'],seats:2,clients:2,rejoin:true,rematch:2,transport:'WebSocket protocol; seating views, not a walk into 305'}));
}finally{
  clearInterval(pulse);
  for(const p of clients) p.socket.terminate();
}
