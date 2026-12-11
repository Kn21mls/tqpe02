import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import WebSocket from 'ws';

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:4695');
assert.equal(base.hostname, '127.0.0.1', 'local-only smoke');
assert.equal(base.protocol, 'http:');
const config = await (await fetch(new URL('/room-service.json', base))).json();
const {version} = await (await fetch(new URL('/school-map.json', base))).json();
assert.equal(config.operatorsPreview, true);
assert.ok(!config.modes.includes('operators'));
const clients = [];
async function until(read, label) {
  for (let i = 0; i < 220; i++) {
    const found = read();
    if (found) return found;
    await wait(25);
  }
  throw Error(label + ': ' + JSON.stringify(clients.map(({game, error}) => ({game,error}))));
}
async function connect(code) {
  const socket = new WebSocket(config.socketURL, {origin:base.origin});
  const peer = {socket, events:[], ack:new Map(), seq:0};
  clients.push(peer);
  socket.on('message', text => {
    const frame = JSON.parse(text);
    if (frame.type === 'snapshot') { peer.game = frame.game; peer.poses = frame.players; peer.ownerEpoch = frame.ownerEpoch; }
    if (frame.type === 'welcome') peer.welcome = frame;
    if (frame.type === 'error') peer.error = frame.error;
    if (frame.type === 'event') peer.events.push(frame);
    if (frame.type === 'command-ack') peer.ack.set(frame.seq, frame.accepted);
  });
  await once(socket, 'open');
  send(peer, {type:'enter', mode:'operators', version, code, commandAcks:true, public:true, ownerEpoch:true});
  return peer;
}
const send = (peer, payload) => peer.socket.send(JSON.stringify(payload));
const op = peer => peer.game?.operators;
const own = peer => peer.poses?.find(p => p.id === peer.welcome?.id)?.pose;
async function command(peer, type, data) {
  const seq = ++peer.seq;
  send(peer, {type, seq, round:peer.game.round, ownerEpoch: peer.ownerEpoch, ...data});
  return (await until(() => peer.ack.has(seq) && [peer.ack.get(seq)], type))[0];
}
const heading = (a,b) => Math.atan2(a[0]-b[0], a[2]-b[2]);
async function adopt(peer, pose, pitch) {
  send(peer, {type:'pose', pose, body:0, pitch});
  await until(() => own(peer)?.every((n,i) => Math.abs(n-pose[i]) < .001), 'accepted pose');
}
try {
  acceptance: {
    const a = await connect();
    await until(() => a.game?.lobbySpawn, 'host authored start');
    const b = await connect(a.welcome.code);
    await until(() => b.game?.lobbySpawn, 'guest authored start');
    assert.equal(a.welcome.max,4);
    const listing = await (await fetch(new URL('/api/lan/rooms?mode=operators',base))).json();
    assert.deepEqual(listing.rooms, [], 'forged public flag cannot publish Operators room');
    const [aPose,bPose] = [a.game.lobbySpawn.slice(),b.game.lobbySpawn.slice()];
    aPose[3] = heading(aPose,bPose);
    bPose[3] = heading(bPose,aPose);
    await adopt(a,aPose,-.3);
    await adopt(b,bPose,0);
    await wait(40);
    send(a,{type:'pose',pose:[aPose[0]+500,aPose[1],aPose[2],aPose[3]],body:0,pitch:0});
    await wait(80);
    assert.ok(own(a).every((n,i) => Math.abs(n-aPose[i]) < .001));
    await wait(35);
    send(a,{type:'pose',pose:[aPose[0]+.1,aPose[1],aPose[2],aPose[3]],body:0,pitch:3.6});
    await wait(80);
    assert.ok(own(a).every((n,i) => Math.abs(n-aPose[i]) < .001));
    assert.equal(await command(a,'start'),true);
    await until(() => op(a)?.holder === a.welcome.id && op(b)?.phase === 'filming','filming phase');
    if (process.env.NIS_OPERATORS_FRAMING === '1') {
      assert.deepEqual(op(a).framing,{minimumMs:1500,maxRange:7});
      await adopt(a,aPose,-.25);
      await adopt(b,bPose,0);
      assert.equal(await command(a,'operators-record'),true);
      assert.equal(await command(a,'operators-framing'),false,'no direct client scoring command');
      for(let i=0;i<12;i++){
        await wait(185);
        await adopt(a,aPose,-.25);
        await adopt(b,bPose,0);
      }
      assert.equal(await command(a,'operators-review'),true);
      await until(()=>op(a)?.result && op(b)?.result,'team reads framing result');
      assert.equal(op(a).result.score,8);
      assert.deepEqual(op(a).result,op(b).result);
      assert.equal(await command(a,'operators-play',{clip:1}),true);
      await until(()=>op(a)?.view?.clip===1 && op(b)?.view?.clip===1,'shared framing review');
      assert.equal(await command(a,'operators-clip',{clip:1}),true);
      const stored=await until(()=>a.events.find(x=>x.action==='operators-clip'),'framing clip').then(x=>x.clip);
      assert.deepEqual(stored.events.map(e=>e.kind),['framing']);
      assert.ok(stored.events[0].at>=1500);
      console.log('PASS actual-school private LAN: paired admission and geometry produced one 8-point sustained framing clip without a client scoring message.');
      break acceptance;
    }
    const goalRun = process.env.NIS_OPERATORS_TARGET === '1';
    if (goalRun) {
      assert.deepEqual(op(a).target,{kind:'simulatedViews',amount:160});
      assert.equal(op(a).result,undefined);
      assert.equal(await command(a,'operators-review'),true);
      await until(()=>op(a)?.result?.targetReached===false && op(b)?.result?.targetReached===false,'missed target both peers');
      assert.equal(await command(b,'operators-rematch'),false);
      assert.equal(await command(a,'operators-rematch'),true);
      await until(()=>a.game?.round===2 && b.game?.round===2,'fresh goal retry on both peers');
      assert.deepEqual(op(a).target,op(b).target);
      assert.equal(op(a).result,undefined);
    }
    await adopt(a,aPose,-.3);
    await adopt(b,bPose,0);
    assert.equal(await command(a,'operators-record'),true);
    await wait(160);
    await adopt(b,[bPose[0],bPose[1]+.31,bPose[2],bPose[3]],0);
    await adopt(a,aPose,-.3);
    await wait(220);
    await adopt(b,bPose,0);
    await wait(220);
    await adopt(a,aPose,-.3);
    await adopt(b,bPose,0);
    assert.equal(await command(a,'operators-offer',{target:b.welcome.id}),true,'LOS/range offer');
    assert.equal(await command(b,'operators-accept'),true,'target accepts');
    assert.equal(await command(b,'operators-review'),false,'not owner');
    assert.equal(await command(a,'operators-review'),true);
    await until(() => op(a)?.phase === 'review' && op(b)?.phase === 'review','review phase');
    assert.equal(op(a).clips[0]?.score,20,'recorded supported jump stunt in the real school');
    if (goalRun) {
      assert.equal(op(a).result.targetReached,true);
      assert.equal(op(b).result.targetReached,true);
      assert.deepEqual(op(a).result,op(b).result);
      console.log('PASS private school team goal missed → owner retry → approved scored clip meets the same target for both peers.');
    }
    assert.equal(await command(b,'operators-play',{clip:1}),true);
    await until(() => op(a)?.view?.clip === 1 && op(b)?.view?.clip === 1,'both anchored playback');
    assert.deepEqual(op(a).view,op(b).view);
    assert.equal(await command(a,'operators-clip',{clip:1}),true);
    const {clip} = await until(() => a.events.find(x => x.action === 'operators-clip'),'clip pull');
    assert.equal(clip.frames[0].camera[4],-.3);
    assert.deepEqual(clip.events.map(e=>e.kind),['stunt']);
    assert.equal(b.events.some(e=>e.action==='operators-clip'),false);
    assert.ok(a.poses.every(player => player.pose === null));
    if (!goalRun && process.env.NIS_OPERATORS_REMATCH === '1') {
      assert.equal(await command(b,'operators-clip',{clip:1}),true);
      await until(()=>op(a)?.result?.teamRequesters===2 && op(b)?.result?.teamRequesters===2,'shared team result exactly two requesters');
      assert.deepEqual(op(a).result,op(b).result);
      assert.equal(op(a).result.score,20);
      assert.equal(op(a).result.originalEvents,1);
      assert.equal(await command(b,'operators-rematch'),false);
      assert.equal(await command(a,'operators-rematch'),true);
      await until(()=>a.game?.round===2 && b.game?.round===2,'rematch epoch shared');
      for (const operator of [a,b]) {
        assert.equal(op(operator).phase,'filming');
        assert.equal(op(operator).view,null);
        assert.deepEqual(op(operator).clips,[]);
        assert.equal(op(operator).result,undefined);
      }
      assert.equal(await command(a,'operators-clip',{round:1,clip:1}),false);
      await adopt(a,aPose,-.3);
      await adopt(b,bPose,0);
      assert.equal(await command(a,'operators-record'),true);
      await wait(245);
      await adopt(a,aPose,-.3);
      await wait(240);
      await adopt(a,aPose,-.3);
      await wait(180);
      assert.equal(await command(a,'operators-review'),true);
      await until(()=>op(a)?.clips?.length,'fresh clip sealed');
      assert.equal(op(a).clips[0].score,0);
      assert.equal(op(a).result.score,0);
      assert.equal(await command(a,'operators-play',{clip:1}),true);
      await until(()=>op(a).view && op(b).view,'new clip shared');
      assert.equal(await command(a,'operators-clip',{clip:1}),true);
      const fresh=await until(()=>a.events.find(x=>x.action==='operators-clip'&&x.round===2),'round-2 distinct clip');
      assert.deepEqual(fresh.clip.events,[]);
      console.log('PASS two actual school peers: replay -> host rematch -> same ID for fresh unscored clip without old review state.');
    }
    console.log('PASS actual school 2 independent LAN sockets: private capacity, legal world poses and pitch, jump capture, camera handoff, shared clip cursor and requester-only data.');
  }
} finally {
  for (const {socket} of clients) socket.close();
}
