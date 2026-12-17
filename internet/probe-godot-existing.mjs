// Only starts a local Worker on loopback. The same name, bindings and state
// remain in use across classic -> Godot-only -> classic. Run after build:arena.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import WebSocket from 'ws';

const port = Number(process.argv[2] ?? '4791');
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65534);
const origin = 'http://127.0.0.1:' + port;
const versionOf = async file => JSON.parse(await readFile(new URL('./assets/' + file, import.meta.url))).version;
const legacy = await versionOf('pin.json'), current = await versionOf('pin-rc07.json');
const state = await mkdtemp(join(tmpdir(), 'nis-local-godot-switch-'));
const sockets = [];
let child;
const env = {...process.env, WRANGLER_SEND_METRICS: 'false', NO_PROXY: '127.0.0.1,localhost'};
for (const key of ['CLOUDFLARE_API_TOKEN','CLOUDFLARE_API_KEY','CLOUDFLARE_EMAIL','CLOUDFLARE_ACCOUNT_ID','CF_API_TOKEN']) delete env[key];

async function until(test, label, timeout = 14000) {
  for (const deadline = Date.now() + timeout; Date.now() < deadline; await wait(45)) {
    if (test()) return;
  }
  throw new Error('Timed out: ' + label);
}

async function start(godot) {
  const driver = process.env.NIS_WRANGLER_JS;
  const args = driver ? [driver] : ['--yes','wrangler@4.170.0'];
  child = spawn(driver ? process.execPath : 'npx', [...args,
    'dev', '--local', '--config', 'internet/wrangler.godot-existing.toml',
    '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', String(port + 1),
    '--persist-to', state, '--var', 'CLIENT_ORIGIN:' + origin,
    '--var', 'GODOT_ROOMS_ONLY:' + (godot ? '1' : '0'), '--var', 'RC07_ROOMS:0',
  ], {stdio: ['ignore', 'pipe', 'pipe'], detached: true, env});
  let log = '', fault;
  child.once('error', error => { fault = error; });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', bytes => { log = (log + bytes).slice(-10000); });
  try {
    await until(() => {
      if (fault || child.exitCode !== null || child.signalCode) throw fault ?? new Error('Local Worker exited');
      return log.includes('Ready on ' + origin);
    }, 'local Worker startup', 35000);
  } catch (error) {
    console.error(log);
    throw error;
  }
}

async function stop() {
  if (!child?.pid || child.exitCode !== null || child.signalCode) return;
  const exited = once(child, 'exit');
  process.kill(-child.pid, 'SIGTERM');
  await exited;
}

async function json(path) {
  const response = await fetch(origin + path, {headers: {Origin: origin}, signal: AbortSignal.timeout(5000)});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  return response.json();
}
const caps = code => json('/rooms?capabilities=1' + (code ? '&room=' + code : ''));
const advertised = async version => assert.deepEqual(await caps(), {operators: 1, mapVersion: version, mapVersions: [version]});

async function enter({version, code, ticket, open = false, requested = version}) {
  const url = new URL(origin.replace('http:', 'ws:') + '/socket');
  if (requested) url.searchParams.set('mapVersion', requested);
  if (code) url.searchParams.set('room', code);
  else if (open) url.searchParams.set('visibility', 'public');
  const ws = new WebSocket(url, {origin, handshakeTimeout: 7000});
  sockets.push(ws);
  const peer = {};
  ws.on('error', error => { peer.fault = error; });
  ws.on('message', bytes => {
    const data = JSON.parse(bytes);
    peer[data.type] = data;
  });
  ws.on('open', () => ws.send(JSON.stringify({type: 'enter', version, code, ticket, mode: 'hunt', public: open})));
  await until(() => {
    if (peer.fault) throw peer.fault;
    return peer.welcome || peer.error;
  }, 'room admission');
  return peer;
}

try {
  await start(false);
  await advertised(legacy);
  const old = await enter({version: legacy, requested: '', open: true});
  assert.equal(old.error, undefined);
  const oldGuest = await enter({version: legacy, code: old.welcome.code});
  assert.equal(oldGuest.error, undefined);
  await until(() => old.snapshot?.players.length === 2, 'legacy roster');
  assert((await json('/rooms')).rooms.some(room => room.code === old.welcome.code));
  await wait(2200); // Periodic checkpoint with both clients still admitted.
  await stop();

  await start(true);
  await advertised(current);
  assert.equal((await caps(old.welcome.code)).roomMapVersion, legacy, 'original pin is untouched');
  assert.equal((await enter({version: legacy, requested: '', code: old.welcome.code})).error?.error, 'room-version');
  assert.equal((await enter({version: legacy})).error?.error, 'room-version');
  assert(!(await json('/rooms')).rooms.some(room => room.code === old.welcome.code));
  const now = await enter({version: current, open: true});
  assert.equal(now.error, undefined);
  const nowGuest = await enter({version: current, code: now.welcome.code});
  assert.equal(nowGuest.error, undefined);
  await until(() => now.snapshot?.players.length === 2, 'current roster');
  assert.equal((await caps(now.welcome.code)).roomMapVersion, current);
  assert((await json('/rooms')).rooms.some(room => room.code === now.welcome.code), 'current room uses its prefixed authority for listing');
  assert.equal((await enter({version: legacy, code: now.welcome.code})).error?.error, 'room-version');
  await stop();

  await start(false);
  await advertised(legacy);
  assert.equal((await enter({version: current, code: now.welcome.code})).error?.error, 'room-version');
  const restoredOld = await enter({version: legacy, code: old.welcome.code, ticket: old.welcome.ticket});
  const restoredGuest = await enter({version: legacy, code: oldGuest.welcome.code, ticket: oldGuest.welcome.ticket});
  assert.equal(restoredOld.welcome?.id, old.welcome.id);
  assert.equal(restoredGuest.welcome?.id, oldGuest.welcome.id);
  await until(() => restoredOld.snapshot?.players.length === 2, 'restored roster');
  console.log('Same Worker: classic → Godot-only → classic. Both map profiles admitted two local clients, cross-map entry was refused, and the classic code restored both identities after rollback.');
} finally {
  for (const socket of sockets) if (socket.readyState === WebSocket.OPEN) socket.close();
  await stop();
  await rm(state, {recursive: true, force: true});
}
