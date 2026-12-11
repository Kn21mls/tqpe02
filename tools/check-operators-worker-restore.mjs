import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {readFile,writeFile} from 'node:fs/promises';
import WebSocket from 'ws';

const [stage,stateFile,port='4704'] = process.argv.slice(2);
assert.ok(['seed','resume'].includes(stage) && stateFile && /^\d{4,5}$/.test(port), 'seed|resume state-file [loopback port]');
const origin='http://127.0.0.1:'+port;
const {version}=JSON.parse(await readFile(new URL('../internet/assets/pin.json',import.meta.url)));
const peers=[];
const emote = process.env.NIS_OPERATORS_EVENT === 'emote';
const expectedScore = emote ? 12 : 20;
const rematch = process.env.NIS_OPERATORS_REMATCH === '1';
async function until(fn, label) {
  for(let i=0;i<200;i++){const value=fn();if(value)return value;await wait(25);}
  throw Error(label+': '+JSON.stringify(peers.map(p=>({error:p.error,phase:p.game?.phase}))));
}
async function connect(code,ticket) {
  const socket = new WebSocket('ws://127.0.0.1:'+port+'/socket',{origin});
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
  if(stage==='seed'){
    const a=await connect();
    await until(()=>a.game?.lobbySpawn,'authoritative school spawn');
    const b=await connect(a.welcome.code);
    await until(()=>b.game?.lobbySpawn,'guest school spawn');
    const ap=a.game.lobbySpawn.slice(), bp=b.game.lobbySpawn.slice();
    ap[3]=Math.atan2(ap[0]-bp[0],ap[2]-bp[2]);
    pose(a,ap,-.3);pose(b,bp);
    assert.ok(await command(a,'start'));
    await until(()=>b.game?.operators?.phase==='filming','filming');
    pose(a,ap,-.3);pose(b,bp);
    assert.ok(await command(a,'operators-record'));
    await wait(160);
    if (emote) {
      pose(a,ap,-.3);
      pose(b,bp);
      assert.ok(await command(b,'emote',{emote:'clap'}));
    } else {
      pose(b,[bp[0],bp[1]+.31,bp[2],bp[3]]);
      pose(a,ap,-.3);
      await wait(215);
      pose(b,bp);
    }
    await wait(emote ? 475 : 250);
    pose(a,ap,-.3);
    assert.ok(await command(a,'operators-stop'));
    assert.ok(await command(a,'operators-review'));
    await until(()=>a.game?.operators?.phase==='review','review');
    assert.equal(a.game.operators.clips[0]?.score,expectedScore);
    assert.ok(await command(a,'operators-play',{clip:1}));
    await until(()=>a.game?.operators?.view?.clip===1 && b.game?.operators?.view?.clip===1,'shared review');
    if (rematch) {
      assert.ok(await command(a,'operators-clip',{clip:1}));
      assert.ok(await command(b,'operators-clip',{clip:1}));
      await until(()=>a.game.operators.clips[0].reviewers===2,'distinct reviewers');
    }
    // Wait for the explicit local checkpoint interval before stopping Workerd.
    await wait(1600);
    await writeFile(stateFile,JSON.stringify({code:a.welcome.code,players:[a,b].map(p=>[p.welcome.id,p.welcome.ticket,p.seq]),
      view:a.game.operators.view, now:a.game.operators.now, epoch:a.epoch}),{mode:0o600,flag:'wx'});
    console.log('Seeded actual school '+(emote ? 'emote' : 'stunt')+' and shared playback; local checkpoint persisted.');
  } else {
    const s=JSON.parse(await readFile(stateFile,'utf8'));
    const stranger=await connect(s.code);
    await until(()=>stranger.error,'reject new guest after archive restore');
    assert.equal(stranger.error,'room-in-progress');
    const restored=[];
    for(const [id,ticket,seq] of s.players){
      const p=await connect(s.code,ticket);
      restored.push(p);
      await until(()=>p.game?.operators?.view,'restored snapshot');
      assert.equal(p.welcome.id,id);
      p.seq=seq; // Real browser transport retains its sequence on reconnect.
      assert.ok(p.epoch>s.epoch);
      assert.ok(p.game.operators.now>s.now);
      assert.deepEqual(p.game.operators.view,s.view);
      assert.equal(p.game.operators.clips[0].score,expectedScore);
      assert.equal(p.game.operators.clips[0].frames,undefined);
      assert.ok(await command(p,'operators-clip',{clip:1}));
      const event=await until(()=>p.events.find(e=>e.action==='operators-clip'),'requester clip');
      assert.equal(event.clip.frames[0].camera[4],-.3);
      assert.deepEqual(event.clip.events.map(e=>e.kind),[emote ? 'comedy' : 'stunt']);
      if (emote) assert.equal(event.clip.events[0].animation?.emote,'clap');
    }
    if (rematch) {
      for (const p of restored) await until(()=>p.game?.operators?.clips?.[0]?.reviewers===2,'deduped restored reviewers');
      assert.equal(await command(restored[1],'operators-rematch'),false);
      assert.equal(await command(restored[0],'operators-rematch'),true);
      for (const p of restored) {
        await until(()=>p.game?.round===2,'fresh Workerd-based rematch');
        assert.equal(p.game.operators.view,null);
        assert.deepEqual(p.game.operators.clips,[]);
      }
      console.log('PASS two unique clip requests persisted without inflation; restored owner starts fresh rematch for both sessions.');
    }
    console.log('PASS fresh Workerd process restored two ticketed players, sealed scored clip and identical advancing-clock anchor; stranger blocked.');
  }
}finally{for(const p of peers)p.socket.terminate();}
