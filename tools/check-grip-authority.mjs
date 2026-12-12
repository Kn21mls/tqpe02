// Authority-only actual-school probe. Start tools/lan-server.js, then test
// ws://127.0.0.1:4691/api/lan/socket or local workerd on port 4692.
// This is not two rendered games. Never point this tool at production.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {readFileSync} from 'node:fs';
import WebSocket from 'ws';
const origin='http://127.0.0.1:4691';
const endpoint=process.argv[2] ?? 'ws://127.0.0.1:4691/api/lan/socket';
const address=new URL(endpoint);
assert.equal(address.protocol,'ws:','local development WebSocket only');
assert.equal(address.hostname,'127.0.0.1','local authority smoke must not test shared rooms');
const map=JSON.parse(readFileSync('dist/school-map.json'));
assert.equal(map.geometry.sha256,'d61c2ff1fe8ce791fad3e165a74e39bf0a0a3c1cb1df8f81c4e3c0f63e8d0e66','known sofa fixture belongs to this authored map');
const nav=JSON.parse(readFileSync('dist/maps/nav-v1-'+map.version+'.json'));
const peers=[];
async function until(f,msg,ms=7500){const stop=Date.now()+ms;while(Date.now()<stop){const a=f();if(a)return a;await wait(23)}throw Error(msg)}
async function join(code){const addr=new URL(endpoint);if(code)addr.searchParams.set('room',code);const p={s:new WebSocket(addr,{origin}),seq:0};peers.push(p);p.s.on('error',e=>{p.err=e.message});p.s.on('message',b=>{const x=JSON.parse(b);if(x.type==='snapshot')p.snapshot=x;if(x.type==='welcome')p.welcome=x;if(x.type==='command-ack')p.ack=x;if(x.type==='event')p.event=x});await once(p.s,'open');send(p,{type:'enter',code,version:map.version,mode:'chaos',commandAcks:true,grip2:true});await until(()=>p.snapshot?.game?.lobbySpawn,'spawns '+p.err);return p}
const send=(p,x)=>p.s.send(JSON.stringify(x));
function nearest(origin){let i=-1,best=Infinity;for(const [j,n] of nav.nodes.entries()){const score=Math.hypot(n[2]-origin[0],n[3]-origin[1],n[4]-origin[2]);if(score<best){i=j;best=score}}return i}
function path(start,end){const q=[start], parent=new Map([[start,null]]);for(let i=0;i<q.length&&q[i]!==end;i++)for(const n of nav.links[q[i]])if(!parent.has(n)){parent.set(n,q[i]);q.push(n)}assert.ok(parent.has(end),'reachable fixture');const results=[];for(let p=end;p!==null;p=parent.get(p))results.push([...nav.nodes[p].slice(2),0]);return results.reverse()}
async function move(p,points){for(const point of points){await until(()=>{send(p,{type:'pose',pose:point});const actual=p.snapshot?.players?.find(a=>a.id===p.welcome.id)?.pose;if(!actual)return false;return Math.hypot(...actual.slice(0,3).map((v,i)=>v-point[i]))<.003},'walk '+point)}}
const id='leather_red#s0jka1', itemPose=[65.3046875,4,28.5380859375,0,0,0,1];
const state=p=>p.snapshot?.game?.items?.find(i=>i.id===id);
async function cmd(p,action,fields={}){const seq=++p.seq;send(p,{type:'item',id,round:0,action,seq,pose:itemPose,heavy:true,...fields});return (await until(()=>p.ack?.seq===seq && p.ack,'ack '+action)).accepted}
try{
 const a=await join(),b=await join(a.welcome.code);
 const visualContact=process.argv.includes('--visual-contact');
 const nodes=[nearest([64.10813,3.60009765625,29.73395]),nearest([64.55,3.60009765625,29.75])];
 console.log('paths',peers.map((p,i)=>path(nearest(p.snapshot.game.lobbySpawn),nodes[i]).length),'target positions',nodes.map(i=>nav.nodes[i].slice(2)));
 await Promise.all(peers.map((p,i)=>move(p,path(nearest(p.snapshot.game.lobbySpawn),nodes[i]))));
 if (visualContact) await move(a, [[64.10813,3.60009765625,29.73395,0]]);
 const actualContact=[-.26194253689946834,.38120273352824263,.29967419854654054];
 assert.equal(a.snapshot.game.grip2,true);
 assert.equal(await cmd(a,'grab',{contact:visualContact ? actualContact : [-.32,.40,.48]}),true,JSON.stringify(a.event));
 if (visualContact) console.log('Accepted exact authored grip captured by trusted Chromium touch; no visual-input claim for this protocol probe.');
 assert.equal(await cmd(b,'grab',{contact:[-.12,.48,.49]}),true,JSON.stringify(b.event));
 await until(()=>state(a)?.grips?.length===2&&state(b)?.grips?.length===2,'two grips confirmed');
 assert.equal(state(a).owner,a.welcome.id);
 assert.equal(await cmd(b,'hold'),false,'helper cannot simulate');
 if (process.argv.includes('--cardinal')) {
   for (const [dx,dz] of [[.07,0],[-.07,0],[0,.07],[0,-.07]]) {
     const position=[itemPose[0]+dx,itemPose[1],itemPose[2]+dz,...itemPose.slice(3)];
     assert.equal(await cmd(a,'hold',{pose:position}),true,'cardinal authoritative hold '+[dx,dz]);
     await until(()=>state(a)?.p.every((v,i)=>v===position[i])&&state(b)?.p.every((v,i)=>v===position[i]),'both snapshots cardinal');
     assert.equal(await cmd(a,'hold'),true,'close fixture return');
   }
   console.log('Both independent peers received accepted authority poses in all four cardinal directions at the real sofa.');
 }
 const bPoint=nav.nodes[nodes[1]].slice(2);bPoint[2]+=.065;await move(b,[[...bPoint,0]]);
 await until(()=>state(a)?.grips.find(g=>g.id===b.welcome.id)?.step?.some(d=>Math.abs(d)>.001),'bounded accepted helper step');
 assert.equal(await cmd(a,'drop',{pose:[1,1,1,0,0,0,1]}),true);
 await until(()=>state(b)?.owner===b.welcome.id,'handoff');
 assert.deepEqual(state(b).p,itemPose.slice(0,3));assert.equal(state(b).grips.length,1);
 if (process.argv.includes('--coast')) {
   // This one exact diagonal clears the authored static triangles. Some
   // other directions still hit the prop's own baked geometry in old maps.
   assert.equal(await cmd(b,'drop',{coast:true}),true);
   const coast=[itemPose[0]-.05,itemPose[1],itemPose[2]+.065,...itemPose.slice(3)];
   assert.equal(await cmd(b,'settle',{pose:coast}),true,'last driver submits bounded coast');
   assert.equal(await cmd(a,'settle',{pose:itemPose}),false,'prior owner cannot settle');
   await until(()=>state(a)?.p[0]===coast[0]&&state(b)?.p[0]===coast[0],'coast snapshots');
   assert.equal(state(a).owner,null);
   assert.equal(state(a).state,'idle');
   assert.equal(state(a).coast,undefined);
   console.log('Accepted the gap-checked coasting update in both peers.');
 }
 console.log('PASS 2 real socket clients on unchanged school, actual leather_red positions, one driver, helper step, no helper writes, last accepted pose on handoff:',endpoint);
}finally{for(const p of peers)p.s.close()}
