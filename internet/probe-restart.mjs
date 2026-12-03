// Run after npm run build:arena. Starts and stops its own local Wrangler.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import WebSocket from 'ws';

const [port = '4720'] = process.argv.slice(2);
const origin = 'http://127.0.0.1:' + port;
const {version} = JSON.parse(await readFile(new URL('./assets/pin.json', import.meta.url)));
const state = await mkdtemp(join(tmpdir(), 'nis-restart-'));
const sockets = [];
let child;

async function until(test, label, timeout = 10000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await test()) return;
    await wait(40);
  }
  throw new Error('Timed out waiting for ' + label);
}

async function start() {
  child = spawn('npx', ['--yes', 'wrangler@4.170.0', 'dev', '--local', '--config', 'internet/wrangler.toml',
    '--ip', '127.0.0.1', '--port', port, '--var', 'CLIENT_ORIGIN:' + origin, '--persist-to', state],
  {stdio: ['ignore', 'pipe', 'pipe'], detached: true});
  let log = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', bytes => {
    log = (log + bytes.toString()).slice(-8000);
  });
  try {
    await until(() => log.includes('Ready on ' + origin), 'local Worker startup', 45000);
  } catch (error) {
    console.error(log);
    throw error;
  }
}

async function stop() {
  if (!child || child.exitCode !== null || child.signalCode) return;
  const exited = once(child, 'exit');
  process.kill(-child.pid, 'SIGTERM');
  await exited;
}

async function enter(code, ticket) {
  const address = new URL(origin.replace('http:', 'ws:') + '/socket');
  if (code) address.searchParams.set('room', code);
  const socket = new WebSocket(address, {origin, handshakeTimeout: 5000});
  sockets.push(socket);
  const result = {send(type, data) { socket.send(JSON.stringify({type, ...data})); }};
  socket.on('message', bytes => { const frame = JSON.parse(bytes); result[frame.type] = frame; });
  await once(socket, 'open');
  result.send('enter', {code, ticket, version, mode: 'chaos'});
  await until(() => result.welcome || result.error, 'admission');
  assert.equal(result.error, undefined);
  return result;
}

try {
  await start();
  const host = await enter();
  const {code, ticket, id} = host.welcome;
  const guest = await enter(code);
  await until(() => host.snapshot?.players.length === 2, 'both players');
  host.send('start');
  await until(() => guest.snapshot?.game.phase === 'loading', 'loading');
  for (const peer of [host, guest]) peer.send('ready', {round: 1});
  await until(() => guest.snapshot?.game.phase === 'round', 'active round');
  const {tick} = guest.snapshot;
  await wait(2200); // At least one periodic checkpoint while the round is active.
  await stop();
  await start();
  const restoredHost = await enter(code, ticket);
  const restoredGuest = await enter(code, guest.welcome.ticket);
  assert.equal(restoredHost.welcome.id, id);
  assert.equal(restoredGuest.welcome.id, guest.welcome.id);
  await until(() => restoredGuest.snapshot?.players.length === 2, 'restored roster');
  assert.equal(restoredGuest.snapshot.game.phase, 'round');
  assert.equal(restoredGuest.snapshot.game.team, 'red');
  assert.equal(restoredGuest.snapshot.game.round, 1);
  assert.ok(restoredGuest.snapshot.tick > tick);
  console.log('A fresh local Worker restored both identities, roles, round and tick from persisted state.');
} finally {
  for (const socket of sockets) socket.close();
  await stop();
  await rm(state, {recursive: true, force: true});
}
