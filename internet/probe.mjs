import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import WebSocket from 'ws';

const [origin = 'http://127.0.0.1:4691', url = 'ws://127.0.0.1:4692/socket'] = process.argv.slice(2);
const {version} = await fetch(new URL('/school-map.json', origin)).then(response => response.json());
const sockets = [];
const send = (peer, packet) => peer.socket.send(JSON.stringify(packet));

async function until(predicate, timeout = 5000) {
  const deadline = performance.now() + timeout;
  while (performance.now() < deadline) {
    if (predicate()) return;
    await wait(25);
  }
  throw new Error('WebSocket snapshot did not reach the expected state');
}

async function connect() {
  const peer = {socket: new WebSocket(url, {origin, handshakeTimeout: 15_000})};
  sockets.push(peer.socket);
  peer.socket.on('message', bytes => {
    const packet = JSON.parse(bytes);
    if (packet.type === 'welcome') peer.welcome = packet;
    if (packet.type === 'snapshot') peer.snapshot = packet;
  });
  await once(peer.socket, 'open');
  return peer;
}

async function enter(peer, code, ticket) {
  send(peer, {type: 'enter', mode: 'hunt', version, code, ticket});
  await until(() => peer.welcome);
  return peer;
}

try {
  const start = performance.now();
  const [host, guest] = await Promise.all([connect(), connect()]);
  await enter(host);
  const coldJoin = Math.round(performance.now() - start);
  assert.equal(host.welcome.max, 2);
  const {code} = host.welcome;
  await enter(guest, code);
  await until(() => host.snapshot?.players.length === 2);
  send(host, {type: 'start'});
  await until(() => guest.snapshot?.game.phase === 'loading');
  for (const peer of [host, guest]) send(peer, {type:'ready', round:1});
  await until(() => guest.snapshot?.game.phase === 'round', 15_000);
  assert.equal(host.snapshot.game.role, 'monitor');
  assert.equal(guest.snapshot.game.role, 'student');
  const disconnected = once(guest.socket, 'close');
  guest.socket.close(1000);
  await disconnected;
  await until(() => host.snapshot?.players.length === 1);
  const returned = await enter(await connect(), code, guest.welcome.ticket);
  assert.equal(returned.welcome.id, guest.welcome.id);
  await until(() => returned.snapshot?.game.phase === 'round');
  assert.equal(returned.snapshot.game.role, 'student');
  console.log('Two clients played a round on local workerd; the reconnect preserved the role. Cold join '+coldJoin+' ms.');
} finally {
  for (const socket of sockets) {
    if (socket.readyState === WebSocket.OPEN) socket.send('{"type":"leave"}');
    socket.close();
  }
}
