// Independent loopback school sockets, not a two-browser visual test.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {readFile} from 'node:fs/promises';
import WebSocket from 'ws';

const [port='4771'] = process.argv.slice(2);
assert.match(port,/^\d{4,5}$/);
const origin='http://127.0.0.1:'+port;
const {version}=JSON.parse(await readFile(new URL('../dist/school-map.json',import.meta.url)));
const peers=[];
async function until(fn, label) {
  for(let i=0;i<200;i++){const value=fn();if(value)return value;await wait(25);}
  throw Error(label+': '+JSON.stringify(peers.map(p=>({error:p.error,phase:p.game?.phase}))));
}
async function connect(code,ticket) {
  const socket = new WebSocket('ws://127.0.0.1:'+port+'/api/lan/socket',{origin});
  const p={socket,events:[],acks:new Map(),seq:0};
  peers.push(p);
  socket.on('message',raw=>{
    const m=JSON.parse(raw);
    if(m.type==='error')p.error=m.error;
    if(m.type==='welcome')p.welcome=m;
    if(m.type==='snapshot'){p.game=m.game;p.owner=m.owner;p.epoch=m.ownerEpoch;p.players=m.players;}
    if(m.type==='command-ack')p.acks.set(m.seq,m.accepted);
    if(m.type==='event')p.events.push(m);
  });
  await once(socket,'open');
  send(p,{type:'enter',mode:'operators',version,code,ticket,commandAcks:true,ownerEpoch:true});
  return p;
}
const send=(p,m)=>p.socket.send(JSON.stringify(m));
async function command(p,type,data){
  const seq=++p.seq;
  send(p,{type,round:p.game.round,ownerEpoch:p.epoch,seq,...data});
  return (await until(()=>p.acks.has(seq)&&[p.acks.get(seq)],type))[0];
}
const pose=(p,posed,pitch=0)=>send(p,{type:'pose',pose:posed,body:0,pitch});
try {
  const a=await connect();
  await until(()=>a.game?.lobbySpawn,'host authored spawn');
  const b=await connect(a.welcome.code);
  await until(()=>b.game?.lobbySpawn,'guest authored spawn');
  const ap=a.game.lobbySpawn.slice(), bp=b.game.lobbySpawn.slice();
  ap[3]=Math.atan2(ap[0]-bp[0],ap[2]-bp[2]);
  pose(a,ap,-.3);pose(b,bp);
  assert.ok(await command(a,'start'));
  await until(()=>b.game?.operators?.phase==='filming','filming');
  const refresh=()=>{pose(a,ap,-.3);pose(b,bp);};
  refresh();
  assert.ok(await command(a,'operators-record'));
  await wait(350);
  refresh();
  assert.ok(await command(b,'emote',{emote:'clap'}));
  await wait(220);
  refresh();
  assert.ok(await command(a,'operators-offer',{target:b.welcome.id}));
  assert.ok(await command(b,'operators-accept'));
  assert.ok(await command(a,'operators-review'));
  await until(()=>a.game?.operators?.phase==='review' && b.game?.operators?.phase==='review','review');
  assert.deepEqual(a.game.operators.result,b.game.operators.result);
  assert.deepEqual(a.game.operators.result.editing,{counts:{funny:1,team:1},bonus:6});
  assert.equal(a.game.operators.result.score,24);
  assert.ok(await command(a,'operators-play',{clip:1}));
  assert.ok(await command(b,'operators-clip',{clip:1}));
  const event=await until(()=>b.events.find(m=>m.action==='operators-clip'),'private clip');
  assert.deepEqual(event.clip.events.map(e=>[e.kind,e.original]),[['comedy',true],['camera-handoff',true]]);
  assert.deepEqual(event.clip.edit,{counts:{funny:1,team:1},bonus:6,combo:'crew-beat'});
  assert.equal(a.events.some(e=>e.action==='operators-clip'),false);
  console.log('PASS actual school: authorized in-frame clap + accepted camera transfer sealed a +6 crew-beat bonus, same totals on both clients and private clip.');
  assert.equal(a.game.operators.result.targetReached,true);
  assert.ok(await command(a,'operators-rematch'));
  await until(()=>a.game?.round===2 && b.game?.round===2,'both advanced');
  assert.deepEqual(a.game.operators.target,{kind:'simulatedViews',amount:160,categories:2});
  assert.deepEqual(a.game.operators.target,b.game.operators.target);
  assert.ok(await command(a,'operators-review'));
  await until(()=>a.game?.operators?.phase==='review','empty challenge sealed');
  assert.equal(a.game.operators.result.targetReached,false);
  assert.ok(await command(a,'operators-rematch'));
  await until(()=>a.game?.round===3 && b.game?.round===3,'same stage retry');
  assert.deepEqual(a.game.operators.target,{kind:'simulatedViews',amount:160,categories:2});
  console.log('PASS two school clients: succeeded first challenge then requested rematch; empty diversity goal fails and retry preserves required categories.');
}finally {
  for(const p of peers) p.socket.close();
}
