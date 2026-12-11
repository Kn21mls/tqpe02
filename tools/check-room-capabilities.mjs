// Compatibility smoke: creates one private room, never deploys or changes configuration.
// Default: local Worker on port 4692. --public: existing NIS production endpoints only.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {request} from 'node:http';
import {Agent} from 'node:https';
import {connect} from 'node:tls';
import {setTimeout as wait} from 'node:timers/promises';
import WebSocket from 'ws';

const publicCheck = process.argv[2] === '--public';
if (process.argv.length > (publicCheck ? 3 : 2)) throw new Error('Usage: node tools/check-room-capabilities.mjs [--public]');
const {version} = JSON.parse(await readFile(new URL('../dist/school-map.json', import.meta.url)));
const config = JSON.parse(await readFile(new URL('../dist/room-service.json', import.meta.url)));
const socketURL = new URL(publicCheck ? config.socketURL : 'ws://127.0.0.1:4692/socket');
const origins = publicCheck
  ? ['https://nisfiles.vercel.app', 'https://tqpe02.vercel.app']
  : ['http://127.0.0.1:4691', 'http://127.0.0.1:4691'];
if (publicCheck) assert.equal(socketURL.href, 'wss://nis-files-rooms.nis-files-game.workers.dev/socket');
const configuredProxy = process.env.WSS_PROXY || process.env.HTTPS_PROXY;
const proxy = publicCheck && configuredProxy ? new URL(configuredProxy) : null;
if (proxy) assert.ok(proxy.protocol === 'http:' && !proxy.username && !proxy.password,
  'use an authorized HTTP CONNECT proxy without credentials, or direct networking');

class Tunnel extends Agent {
  createConnection(_options, done) {
    const target = socketURL.hostname + ':443';
    const q = request({hostname: proxy.hostname, port: proxy.port || 80, method: 'CONNECT',
      path: target, headers: {Host: target}, agent: false});
    q.once('error', done);
    q.once('connect', (response, socket, head) => {
      if (response.statusCode !== 200) {
        socket.destroy();
        done(new Error('HTTP CONNECT ' + response.statusCode));
        return;
      }
      if (head.length) socket.unshift(head);
      const secure = connect({socket, servername: socketURL.hostname});
      secure.once('error', done);
      secure.once('secureConnect', () => {
        secure.removeListener('error', done);
        done(null, secure);
      });
    });
    q.end();
  }
}

const peers = [];
async function until(predicate, what, timeout = 12000) {
  const end = performance.now() + timeout;
  while (performance.now() < end) {
    const error = peers.find(p => p.error)?.error;
    if (error) throw Error(error);
    const result = predicate();
    if (result) return result;
    await wait(70);
  }
  throw Error('Timed out waiting for ' + what);
}

function send(peer, packet) { peer.ws.send(JSON.stringify(packet)); }

async function join(origin, modern, code) {
  const address = new URL(socketURL);
  if (code) address.searchParams.set('room', code);
  const agent = proxy ? new Tunnel() : undefined;
  const p = {agent, ws: new WebSocket(address, {origin, agent, handshakeTimeout: 10000})};
  peers.push(p);
  p.ws.on('open', () => send(p, {type: 'enter', mode: 'chaos', version,
    ...(code ? {code} : {}), ...(modern ? {grip2: true, shove: true, bodyCarry: true} : {})}));
  p.ws.on('error', error => { p.error = error.message; });
  p.ws.on('message', raw => {
    const frame = JSON.parse(raw.toString('utf8'));
    if (frame.type === 'welcome') p.welcome = frame;
    if (frame.type === 'snapshot') p.snapshot = frame;
    if (frame.type === 'error') p.error = frame.error;
  });
  await until(() => p.welcome, 'room welcome');
  return p;
}

try {
  const host = await join(origins[0], true);
  const guest = await join(origins[1], false, host.welcome.code);
  assert.equal(host.welcome.code, guest.welcome.code);
  send(host, {type: 'start'});
  const [h, g] = await until(() => peers.every(p => p.snapshot?.game.phase === 'loading')
    && peers.map(p => p.snapshot.game), 'loading on both clients');
  send(host, {type: 'ready', round: h.round});
  send(guest, {type: 'ready', round: g.round});
  await until(() => peers.every(p => p.snapshot?.game.phase === 'round'), 'active round on both clients');

  // Move neither avatar. Keep each at its own server-authorized spawn and
  // wait out the four-second spawn grace before attributing absent shove.
  for (let i = 0; i < 12; i++) {
    for (const p of peers) {
      const pose = p.snapshot.game.spawn ?? [h, g][peers.indexOf(p)].spawn;
      if (pose?.length === 4) send(p, {type: 'pose', pose, body: 0});
    }
    await wait(450);
  }
  await until(() => peers.every(p => p.snapshot?.players.find(x => x.id === p.welcome.id)?.pose?.length === 4),
    'both authoritative grounded spawn poses');
  const modern = host.snapshot.game, legacy = guest.snapshot.game;
  const result = {
    environment: publicCheck ? 'public' : 'local-worker', map: version,
    admittedBothOrigins: true, activePrivateChaos: true, waitedThroughSpawnGrace: true,
    modern: {grip2: modern.grip2 === true, shove: modern.shoveAvailable === true,
      acknowledgedRecovery: Object.hasOwn(modern, 'myFall')},
    legacy: {grip2: legacy.grip2 === true, shove: legacy.shoveAvailable === true},
    notice: 'Carry is not inferred from a list of targets: that requires an eligible fallen teammate and separately tested consent.',
  };
  assert.deepEqual(result.legacy, {grip2: false, shove: false});
  if (!publicCheck) assert.deepEqual(result.modern, {grip2: true, shove: true, acknowledgedRecovery: true});
  console.log(JSON.stringify(result, null, 2));
} finally {
  for (const p of peers) {
    if (p.ws.readyState === WebSocket.OPEN) {
      send(p, {type: 'leave'});
      p.ws.close();
    } else if (p.ws.readyState === WebSocket.CONNECTING) p.ws.terminate();
  }
  await wait(180);
  for (const p of peers) p.agent?.destroy();
}
