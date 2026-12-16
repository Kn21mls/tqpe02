// Protocol-only two-peer loopback check; this is not a rendered/human acceptance run.
// Start with NIS_PLAYTEST_RECOVERY_W4=1 npm run lan -- --rc07 --zones --loopback,
// then pass the exact printed http://127.0.0.1:PORT address. Uses only synthetic private rooms.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import WebSocket from 'ws';

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:4708');
assert.equal(base.hostname,'127.0.0.1','loopback only');
assert.equal(base.protocol,'http:');
const fetchJSON = async path => {
  const response=await fetch(new URL(path,base));
  assert.equal(response.status,200);
  return response.json();
};
const config=await fetchJSON('/room-service.json');
assert.equal(config.chaosCircuit,true);
const {mapVersion:version}=await fetchJSON('/api/lan/rooms?capabilities=1');
const clients = [];
async function until(read, what, limit=6000) {
  const start=Date.now();
  while(Date.now()-start<limit) {
    const got=read();
    if(got) return got;
    await wait(30);
  }
  throw Error(what + ' · ' + clients.map(peer=>[peer.game?.phase,peer.game?.chaosCircuit?.lap,peer.game?.blue,peer.game?.red,peer.error,peer.last].join('/')).join(' | '));
}
async function connect(code, ticket, paired=true) {
  const socket=new WebSocket(config.socketURL,{origin:base.origin});
  const peer={socket, acks:new Map(),seq:0,items:new Map(),sent:0};
  clients.push(peer);
  socket.on('message', raw=>{
    const frame=JSON.parse(raw);
    if(frame.type==='snapshot') peer.snapshot=frame,peer.game=frame.game;
    if(frame.type==='welcome') peer.welcome=frame;
    if(frame.type==='error') peer.error=frame.error;
    if(frame.type==='command-ack') peer.acks.set(frame.seq,frame.accepted);
    if(frame.type==='event' && frame.action==='item') peer.items.set(frame.id,frame.state);
    if(frame.type==='event' && frame.action==='item-reject') peer.last=frame.reason;
  });
  await once(socket,'open');
  send(peer,{type:'enter',mode:'chaos',version,zoneRevision:config.zoneRevision,code,ticket,
    ...(paired && {chaosCircuit:true,chaosDelivery:true,ownerEpoch:true,commandAcks:true})});
  await until(()=>peer.welcome || peer.error,'room answer');
  return peer;
}
const send=(peer,event)=>peer.socket.send(JSON.stringify(event));
async function command(peer,type,data={}) {
  const seq=++peer.seq;
  send(peer,{type,seq,round:peer.game.round,ownerEpoch:peer.snapshot.ownerEpoch,...data});
  const [accepted]=await until(()=>peer.acks.has(seq)&&[peer.acks.get(seq)],'ack '+type);
  return accepted;
}
const own=peer=>peer.snapshot?.players.find(p=>p.id===peer.welcome?.id)?.pose;
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[2]-b[2]);
const near= (a,b) => a?.every((c,i)=>Math.abs(c-b[i])<=.002);
async function move(peer,pose) {
  send(peer,{type:'pose',pose,body:0});
  await until(()=>near(own(peer),pose),'accepted movement step');
  peer.sent++;
  await wait(45);
}
async function toward(peer, target, lookAt, carry) {
  const start=own(peer) ?? peer.game.spawn;
  const yaw=Math.atan2(target[0]-lookAt[0],target[2]-lookAt[2]);
  const steps=Math.max(1,Math.ceil(distance(start,target)/.22));
  for(let i=1;i<=steps;i++) {
    const pose=start.map((p,j)=>j===3?yaw:p+(target[j]-p)*i/steps);
    await move(peer,pose);
    if(carry) await carry(pose);
  }
}
const cargo= (peer,id,action,position,opts={}) => command(peer,'item',
  {id,action,lap:peer.game.chaosCircuit.lap,pose:[...position,0,0,0,1],...opts});
const itemFor=(peer,id)=>peer.game.items?.find(item=>item.id===id);
async function playLeg(peer, opposition, lap) {
  const {kind,goal}=peer.game.chaosCircuit;
  const nearest = peer.game.items.filter(item => item.state === 'idle').sort((a,b)=>distance(a.p,goal)-distance(b.p,goal))[0];
  const {id,p:pad}=nearest;
  const floor=goal[1], span=distance(pad,goal);
  const direction=[(goal[0]-pad[0])/span,0,(goal[2]-pad[2])/span];
  const point=(step,height=0)=>[pad[0]+direction[0]*step,floor+height,pad[2]+direction[2]*step];
  await move(peer,peer.game.spawn);
  await toward(peer,point(-1.22),goal);
  if(lap===2) assert.equal(await cargo(peer,id,'grab',pad,{lap:1}),false);
  assert.equal(await command(peer,'panel',{index:0}),false);
  assert.equal(await cargo(peer,id,'grab',pad),true);
  await until(()=>itemFor(opposition,id)?.owner===peer.welcome.id,'same accepted grip');
  const scoreTeam=peer.game.team, before=peer.game[scoreTeam];
  assert.equal(await cargo(peer,id,'hold',point(0,1.35)),true);
  if(kind==='intercept') {
    await toward(peer,point(span-1.84),goal,async pose=>{
      assert.equal(await cargo(peer,id,'hold',[pose[0]+direction[0]*1.22,floor+1.35,pose[2]+direction[2]*1.22]),true);
    });
    const drop=point(span-.62,1.35);
    assert.equal(await cargo(peer,id,'drop',drop),true);
    assert.equal(await cargo(peer,id,'drop',drop),false);
  } else {
    const launch=point(span-3.25,1.35);
    await toward(peer,point(span-4.47),goal,async pose=>{
      assert.equal(await cargo(peer,id,'hold',[pose[0]+direction[0]*1.22,floor+1.35,pose[2]+direction[2]*1.22]),true);
    });
    assert.equal(await cargo(peer,id,'throw',launch,{velocity:[direction[0]*8,0,direction[2]*8]}),false);
    assert.equal(await cargo(peer,id,'throw',launch,{velocity:[direction[0]*6.5,0,direction[2]*6.5]}),true);
    await until(()=>opposition.items.get(id)==='idle' && peer.game[scoreTeam]>before,'real flight followed by landing');
  }
  const points=kind==='toss'?2:1;
  await until(()=>[peer,opposition].every(p=>p.game[scoreTeam]===before+points),'credited by both peers');
  console.log('Lap',lap,kind,'+',points,'on',scoreTeam,'through accepted crate motion');
}
try {
  const old = await connect(undefined,undefined,false);
  assert.equal(old.error,'room-playtest-version');
  const host = await connect();
  await until(()=>host.game?.lobbySpawn,'host lobby');
  let guest = await connect(host.welcome.code);
  await until(()=>guest.game?.lobbySpawn,'guest lobby');
  assert.equal(await command(guest,'start'),false);
  assert.equal(await command(host,'start'),true);
  await until(()=>[host,guest].every(p=>p.game?.phase==='loading'),'new round loading');
  for(const p of [host,guest]) assert.equal(await command(p,'ready'),true);
  await until(()=>[host,guest].every(p=>p.game?.phase==='round' && p.game.chaosCircuit?.lap===1),'begin leg one');
  const prior=guest.welcome, priorSeq=guest.seq;
  await move(guest,guest.game.spawn);
  guest.socket.terminate();
  const stale = await connect(prior.code,prior.ticket,false);
  assert.equal(stale.error,'room-playtest-version');
  guest=await connect(prior.code,prior.ticket);
  guest.seq=priorSeq; // the browser keeps its command counter across transport reconnects
  assert.equal(guest.welcome.id,prior.id);
  await until(()=>guest.game?.phase==='round'&&guest.game.chaosCircuit?.lap===1,'paired guest resumes');
  await playLeg(host,guest,1);
  const first=host.game.chaosCircuit.kind;
  await until(()=>[host,guest].every(p=>p.game?.phase==='round' && p.game.chaosCircuit?.lap===2),'leg two timer',50000);
  assert.notEqual(host.game.chaosCircuit.kind,first);
  // Take the second leg on the already accepted original spawn; stay in-room.
  await playLeg(guest,host,2);
  await until(()=>[host,guest].every(p=>p.game?.phase==='final'),'natural final timer',50000);
  assert.equal(host.game.red+host.game.blue,3);
  assert.equal(guest.game.winner,host.game.winner);
  const winner=host.game.winner;
  const score=[host.game.blue,host.game.red];
  assert.equal(await command(guest,'start'),false);
  assert.equal(await command(host,'start'),true);
  await until(()=>[host,guest].every(p=>p.game?.round===2),'second-round reset');
  assert.equal(host.game.blue+host.game.red,0);
  assert.equal(guest.game.chaosCircuit.points,0);
  console.log(JSON.stringify({version,zoned:Boolean(config.zoneRevision),winner,score,steps:host.sent+guest.sent,rematch:2,clients:2,rejoin:true,transport:'WebSocket protocol, not rendered or human'}));
} finally {
  for(const p of clients) p.socket.terminate();
}
