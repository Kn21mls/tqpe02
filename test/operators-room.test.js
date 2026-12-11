import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {WebSocket, WebSocketServer} from 'ws';
import {createRoomHub} from '../room-hub.js';
import {createRoomMessageHandler} from '../room-socket.js';
import {createOperatorsRoomRules} from '../room-operators.js';
import {operatorsRules, sampleOperatorsClip} from '../operators-round.js';

test('independent sockets record, hand off and fetch synchronized VHS playback within the team', async t => {
  let time = 10_000;
  const mapVersion = 'e'.repeat(64);
  const rules = createOperatorsRoomRules({visible: () => true, cameraPose: ([x, y, z, yaw]) => [x, y + 1.6, z, yaw]});
  const hub = createRoomHub({mapVersion, modes: {operators: rules}, now: () => time});
  const server = new WebSocketServer({host: '127.0.0.1', port: 0});
  t.after(() => { for (const socket of server.clients) socket.terminate(); server.close(); });
  let processed;
  server.on('connection', socket => {
    const handle = createRoomMessageHandler(hub, socket, () => time);
    socket.on('message', data => { handle(data.toString()); processed?.(); });
    socket.on('close', () => hub.drop(socket));
  });
  await once(server, 'listening');
  async function client() {
    const socket = new WebSocket('ws://127.0.0.1:' + server.address().port);
    const messages = [];
    const waiters = new Set();
    socket.on('message', buf => {
      const message = JSON.parse(buf);
      messages.push(message);
      for (const callback of waiters) callback(message);
    });
    await once(socket, 'open');
    t.after(() => socket.terminate());
    return {
      messages,
      send(payload) { return new Promise(resolve => { processed = resolve; socket.send(JSON.stringify(payload)); }); },
      wait(predicate) {
        const old = messages.findLast(predicate);
        if (old) return Promise.resolve(old);
        return new Promise((resolve, reject) => {
          const timeout = setTimeout(() => { waiters.delete(callback); reject(new Error('Expected room response')); }, 2000);
          function callback(value) {
            if (predicate(value)) { clearTimeout(timeout); waiters.delete(callback); resolve(value); }
          }
          waiters.add(callback);
        });
      },
    };
  }
  const a = await client(), b = await client(), extra = await client();
  await a.send({type: 'enter', mode: 'operators', version: mapVersion});
  const wa = await a.wait(m => m.type === 'welcome');
  await a.send({type: 'start'});
  await a.wait(m => m.error === 'room-action');
  await b.send({type: 'enter', code: wa.code, version: mapVersion});
  const room = hub.rooms.get(wa.code);
  assert.equal(rules.metaprogressionResult(room, wa.id), null);
  const wb = await b.wait(m => m.type === 'welcome');
  await a.send({type: 'start'});
  await extra.send({type: 'enter', code: wa.code, version: mapVersion});
  await extra.wait(m => m.error === 'room-in-progress');
  const update = async (x, carrier = a) => {
    await a.send({type:'pose', pose:[carrier === a ? x : 0, 0, 0, 0]});
    await b.send({type:'pose', pose:[carrier === b ? x : 0, 0, -2, 0]});
    hub.tick();
  };
  await update(0);
  await a.send({type:'operators-record'});
  assert.equal(rules.signal(hub.rooms.get(wa.code), 'anomaly', [0, 1.6, -5], time), true);
  time += 250;
  await update(1);
  time += 400;
  await update(1.25);
  await a.send({type:'operators-offer', target:wb.id});
  await b.send({type:'operators-accept'});
  await a.send({type:'operators-clip', clip:1});
  assert.equal(a.messages.some(m => m.action === 'operators-clip'), false);
  await b.send({type:'operators-record'});
  time += 625;
  await update(.3, b);
  await b.send({type:'operators-stop'});
  time = 10_000 + operatorsRules.roundMs;
  hub.tick();
  assert.deepEqual(rules.metaprogressionResult(room, wa.id), {round:1, qualifiedClips:1});
  assert.equal(rules.metaprogressionResult(room, wb.id), null, 'empty clip grants no contribution');
  assert.equal(rules.metaprogressionResult(room, 'outsider'), null);
  const restored = {...room, game:rules.checkpointGame(room), players:new Map([...room.players].map(([id, player])=>[id,{...player}]))};
  assert.equal(rules.restoreGame(restored,time), true);
  assert.deepEqual(rules.metaprogressionResult(restored, wa.id), {round:1, qualifiedClips:1});
  const review = await a.wait(m => m.game?.operators?.phase === 'review');
  assert.equal(review.game.operators.clips.length, 2);
  assert.equal(JSON.stringify(review).includes('qualifiedClips'), false);
  assert.equal(review.game.operators.clips[0].score, 50);
  assert.equal(review.game.operators.clips[1].owner, wb.id);
  assert.ok(review.players.every(player => player.pose === null));
  assert.ok(review.game.operators.clips.every(clip => clip.frames === undefined));
  await b.send({type:'operators-play', clip:1});
  time += 600;
  hub.tick();
  const hasPlay = m => m.game?.operators?.view?.clip === 1;
  assert.deepEqual((await a.wait(hasPlay)).game.operators.view, (await b.wait(hasPlay)).game.operators.view);
  await a.send({type:'operators-clip', clip:1});
  const delivered = await a.wait(m => m.action === 'operators-clip');
  assert.equal(sampleOperatorsClip(delivered.clip, 125).camera[0], .5);
  assert.equal(b.messages.some(m => m.action === 'operators-clip'), false);
  assert.equal(extra.messages.some(m => m.action === 'operators-clip'), false);
  await b.send({type:'operators-rematch',round:1});
  assert.equal(b.messages.some(m => m.game?.round === 2),false,'guest cannot start rematch');
  await a.send({type:'operators-rematch',round:1});
  hub.tick();
  const rematchA = await a.wait(m => m.game?.round === 2);
  const rematchB = await b.wait(m => m.game?.round === 2);
  for (const next of [rematchA,rematchB]) {
    assert.equal(next.game.operators.phase,'filming');
    assert.equal(next.game.operators.view,null);
    assert.deepEqual(next.game.operators.clips,[]);
    assert.equal(next.game.operators.recording,null);
    assert.ok(next.players.every(player=>player.pose===null),'no cached feet become new-round evidence');
  }
  assert.equal(rules.metaprogressionResult(room, wa.id), null, 'rematch never reuses old evidence');
  const errorsBefore = a.messages.filter(m=>m.error==='room-action').length;
  await a.send({type:'operators-clip',clip:1,round:1});
  await a.wait(m=>m.error==='room-action'); // distinct count below guards use of this recorded old command
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(a.messages.filter(m=>m.error==='room-action').length,errorsBefore+1);
});
