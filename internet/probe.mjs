import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import WebSocket from 'ws';
import {roomCapacity} from '../room-hub.js';

const [origin = 'http://127.0.0.1:4691', url = 'ws://127.0.0.1:4692/socket'] = process.argv.slice(2);
const {version} = await fetch(new URL('/school-map.json', origin)).then(response => response.json());
const sockets = [];
const send = (peer, packet) => peer.socket.send(JSON.stringify(packet));

async function until(predicate, description, timeout = 5000) {
  const deadline = performance.now() + timeout;
  while (performance.now() < deadline) {
    if (predicate()) return;
    await wait(25);
  }
  throw new Error('Timed out waiting for ' + description);
}

async function enter({code, ticket, mode = 'hunt', published, capacity, clientVersion = version, expectedError} = {}) {
  const address = new URL(url);
  if (code) address.searchParams.set('room', code);
  if (published) address.searchParams.set('visibility', 'public');
  const peer = {socket: new WebSocket(address, {origin, handshakeTimeout: 30_000})};
  sockets.push(peer.socket);
  peer.socket.on('message', bytes => {
    const packet = JSON.parse(bytes);
    if (packet.type === 'welcome') peer.welcome = packet;
    if (packet.type === 'snapshot') peer.snapshot = packet;
    if (packet.type === 'error') peer.error = packet.error;
  });
  await once(peer.socket, 'open');
  send(peer, {type: 'enter', mode, version: clientVersion, code, ticket, capacity});
  await until(() => peer.welcome || peer.error, 'admission');
  if (expectedError) {
    assert.equal(peer.error, expectedError);
    peer.socket.close();
  } else {
    assert.equal(peer.error, undefined);
    assert.equal(peer.welcome.max, capacity ?? roomCapacity);
    if (code) assert.equal(peer.welcome.code, code);
  }
  return peer;
}

async function listing(params = {}) {
  const address = new URL('/rooms', url);
  address.protocol = address.protocol === 'wss:' ? 'https:' : 'http:';
  address.search = new URLSearchParams(params);
  const response = await fetch(address, {headers: {Origin: origin}});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  return (await response.json()).rooms;
}

async function start(peers) {
  const [owner] = peers;
  await until(() => owner.snapshot?.players.length === peers.length, 'complete roster');
  send(owner, {type: 'start'});
  await until(() => peers.every(peer => peer.snapshot?.game.phase === 'loading'), 'loading');
  for (const peer of peers) send(peer, {type: 'ready', round: 1});
  await until(() => peers.every(peer => peer.snapshot?.game.phase === 'prep'), 'ready');
}

try {
  const started = performance.now();
  const host = await enter();
  const coldJoin = Math.round(performance.now() - started);
  const {code} = host.welcome;
  const [seek, chaos] = await Promise.all([enter({mode: 'seek', published: true}), enter({mode: 'chaos', published: true, capacity: 8})]);
  assert.equal(new Set([code, seek.welcome.code, chaos.welcome.code]).size, 3);
  assert.deepEqual(await listing({mode: 'chaos', capacity: 8}), [
    {code: chaos.welcome.code, mode: 'chaos', players: 1, capacity: 8},
  ]);
  assert.equal((await listing()).some(room => room.code === code), false);
  await enter({code, clientVersion: '0'.repeat(64), expectedError: 'room-version'});

  const guests = await Promise.all(Array.from({length: roomCapacity - 1}, () => enter({code})));
  await enter({code, expectedError: 'room-full'});
  const [hider, teammate] = await Promise.all([enter({code: seek.welcome.code}), enter({code: chaos.welcome.code, capacity: 8})]);
  await Promise.all([start([host, ...guests]), start([seek, hider]), start([chaos, teammate])]);
  assert.deepEqual(await listing(), []);
  assert.equal(hider.snapshot.game.role, 'hider');
  assert.equal(seek.snapshot.players.find(player => player.id === hider.welcome.id).pose, null);
  assert.equal(teammate.snapshot.game.team, 'red');
  assert.equal(chaos.snapshot.game.team, 'blue');
  assert.deepEqual(new Set(host.snapshot.players.map(p => p.id)), new Set([host, ...guests].map(p => p.welcome.id)));

  await until(() => host.snapshot?.game.phase === 'round', 'Hunt round', 12_000);
  assert.equal(host.snapshot.game.role, 'monitor');
  // A disconnected owner keeps the role and yields the controls to the next connected player.
  const disconnected = once(host.socket, 'close');
  host.socket.close(1000);
  await disconnected;
  await until(() => guests[0].snapshot.players.length === roomCapacity - 1, 'owner handoff');
  assert.ok(guests.some(peer => peer.welcome.id === guests[0].snapshot.owner));
  const returned = await enter({code, ticket: host.welcome.ticket});
  assert.equal(returned.welcome.id, host.welcome.id);
  await until(() => returned.snapshot?.game.phase === 'round', 'reconnected round');
  assert.equal(returned.snapshot.game.role, 'monitor');
  assert.notEqual(returned.snapshot.owner, returned.welcome.id);
  await until(() => seek.snapshot.game.phase === 'round', 'Seek round', 15_000);
  assert.equal(chaos.snapshot.game.phase, 'round');
  await Promise.all([seek, hider].map(async peer => {
    const closed = once(peer.socket, 'close');
    send(peer, {type: 'leave'});
    await closed;
  }));
  await enter({code: seek.welcome.code, expectedError: 'room-unavailable'});
  assert.equal(chaos.snapshot.players.length, 2);
  console.log('Local workerd: three independent matches (Hunt 12, Seek 2, Chaos 2), public discovery, 8-slot option and private invites, version/full errors, owner handoff, role recovery and expired invitation. Cold Hunt join: ' + coldJoin + ' ms.');
} finally {
  for (const socket of sockets) {
    if (socket.readyState === WebSocket.OPEN) socket.send('{"type":"leave"}');
    socket.close();
  }
}
