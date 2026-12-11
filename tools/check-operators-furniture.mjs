// Actual unchanged school and two independent private WebSockets. Not a
// proof of a rendered or physical-device playtest.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {readFileSync} from 'node:fs';
import WebSocket from 'ws';
import {sampleOperatorsClip} from '../operators-round.js';
const address=new URL(process.argv[2]??'ws://127.0.0.1:4746/api/lan/socket');
assert.equal(address.protocol,'ws:'); assert.equal(address.hostname,'127.0.0.1');
const origin='http://'+address.host;
const map=JSON.parse(readFileSync('dist/school-map.json'));
assert.equal(map.geometry.sha256,'d61c2ff1fe8ce791fad3e165a74e39bf0a0a3c1cb1df8f81c4e3c0f63e8d0e66','known authored sofa fixture');
const nav=JSON.parse(readFileSync('dist/maps/nav-v1-'+map.version+'.json'));
const peers=[];
async function until(f,msg,ms=7500){const stop=Date.now()+ms;while(Date.now()<stop){const a=f();if(a)return a;await wait(23)}throw Error(msg)}
async function join(code,grip2=true){
 const p={s:new WebSocket(address,{origin}),seq:0,events:[]};peers.push(p);
 p.s.on('message',raw=>{const x=JSON.parse(raw);if(x.type==='snapshot')p.snapshot=x;if(x.type==='welcome')p.welcome=x;if(x.type==='command-ack')p.ack=x;if(x.type==='event')p.events.push(x);});
 await once(p.s,'open');
 send(p,{type:'enter',code,version:map.version,mode:'operators',commandAcks:true,grip2});
 await until(()=>p.snapshot?.game?.lobbySpawn,'school spawn');return p;
}
const send=(p,x)=>p.s.send(JSON.stringify(x));
function nearest(origin){let i=-1,best=Infinity;for(const [j,n] of nav.nodes.entries()){const score=Math.hypot(n[2]-origin[0],n[3]-origin[1],n[4]-origin[2]);if(score<best){i=j;best=score}}return i}
function path(start,end){const q=[start], parent=new Map([[start,null]]);for(let i=0;i<q.length&&q[i]!==end;i++)for(const n of nav.links[q[i]])if(!parent.has(n)){parent.set(n,q[i]);q.push(n)}assert.ok(parent.has(end),'reachable fixture');const results=[];for(let p=end;p!==null;p=parent.get(p))results.push([...nav.nodes[p].slice(2),0]);return results.reverse()}
async function move(p,points){for(const point of points){await until(()=>{send(p,{type:'pose',pose:point,body:0,pitch:p.pitch ?? 0});const actual=p.snapshot?.players?.find(a=>a.id===p.welcome.id)?.pose;if(!actual)return false;return Math.hypot(...actual.slice(0,3).map((v,i)=>v-point[i]))<.003},'walk '+point)}}
const id='leather_red#s0jka1', itemPose=[65.3046875,4,28.5380859375,0,0,0,1];
const state=p=>p.snapshot?.game?.items?.find(i=>i.id===id);
async function cmd(p,type,fields={}){
 const seq=++p.seq;
 send(p,{type,round:p.snapshot.game.round,ownerEpoch:p.snapshot.ownerEpoch,seq,...fields});
 return (await until(()=>p.ack?.seq===seq && p.ack,'ack '+type)).accepted;
}
try{
 const a=await join(),b=await join(a.welcome.code,false);
 assert.equal(await cmd(a,'start'),true,'owner starts only current epoch');
 await until(()=>a.snapshot.game?.operators?.phase==='filming','filming');
 const node=nearest([64.10813,3.60009765625,29.73395]);
 await move(a,path(nearest(a.snapshot.game.spawn),node));
 await until(()=>a.snapshot.game?.operators?.phase==='filming','filming');
 assert.equal(a.snapshot.game.grip2,true);
 assert.equal(b.snapshot.game.grip2,undefined,'do not advertise an unnegotiated capability');
 const driver=[64.10813,3.60009765625,29.73395,0];
 driver[3]=Math.atan2(driver[0]-itemPose[0],driver[2]-itemPose[2]);
 a.pitch=-.55;
 await move(a,[driver]);
 assert.equal(await cmd(a,'item',{id,action:'grab',heavy:true,contact:[-.32,.40,.48],pose:itemPose}),true,'authoritative authored grab');
 await until(()=>state(a)?.owner===a.welcome.id && state(b)?.owner===a.welcome.id,'both accepted');
 send(a,{type:'pose',pose:driver,body:0,pitch:a.pitch});
 await wait(75);
 assert.equal(await cmd(a,'operators-record'),true);
 for(let j=1;j<=3;j++){
   await wait(170);
   const next=[driver[0]+.071*j,driver[1],driver[2],driver[3]];
   await move(a,[next]);
   const turn=.021*j;
   const pose=[itemPose[0]+.071*j,itemPose[1],itemPose[2],0,Math.sin(turn/2),0,Math.cos(turn/2)];
   const accepted=await cmd(a,'item',{id,action:'hold',heavy:true,pose});
   assert.ok(accepted,JSON.stringify({attempt:j,actual:state(a),reason:a.events.at(-1)}));
   await until(()=>state(b)?.p[0]===pose[0],'shared accepted transform');
 }
 await wait(200);
 assert.equal(await cmd(a,'operators-review'),true);
 await until(()=>a.snapshot.game.operators?.phase==='review','review');
 assert.equal(state(a)?.owner,null,'review settles active grip before it is published');
 assert.equal(state(a)?.state,'idle');
 assert.equal(await cmd(b,'operators-play',{clip:1}),true);
 await until(()=>b.snapshot.game.operators?.view?.clip===1,'shared cursor');
 assert.equal(await cmd(b,'operators-clip',{clip:1}),true);
 const {clip}=await until(()=>b.events.find(x=>x.action==='operators-clip'),'requested tracked clip');
 const timeline=clip.frames.flatMap(frame=>frame.objects??[]).filter(([key])=>key===id);
 assert.ok(timeline.length>=3,JSON.stringify(clip.frames.map(f=>f.objects)));
 assert.ok(timeline.at(-1)[1][0]-timeline[0][1][0]>.18,'distinct accepted displacement recorded');
 assert.ok(Math.abs(timeline.at(-1)[2][1])>.02,'accepted yaw is also recorded');
 assert.equal(clip.score,10);
 assert.deepEqual(clip.events.map(event=>event.kind),['prop-motion']);
 assert.deepEqual(sampleOperatorsClip(clip,clip.duration).objectIds,[id]);
 assert.equal(a.events.some(e=>e.action==='operators-clip'),false,'peer-specific clip payload');
 console.log('PASS two real authored-school room sockets: sofa admitted at catalogue home, grounded movement accepted through shared authority, distinct camera-visible pose history replayed.');
}finally{for(const p of peers)p.s.close()}
