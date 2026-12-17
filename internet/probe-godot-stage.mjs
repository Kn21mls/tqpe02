/*
 * Exercise isolation while both local deployments are alive. No public hosts
 * or production rooms are accepted. For match lifecycle use the Godot Boot pair.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import WebSocket from 'ws';

const legacy = JSON.parse(await readFile(new URL('./assets/pin.json', import.meta.url))).version;
const current = JSON.parse(await readFile(new URL('./assets/pin-rc07.json', import.meta.url))).version;
const gate = (port, site) => ({
  endpoint: 'ws://127.0.0.1:' + port + '/socket',
  rooms: 'http://127.0.0.1:' + port + '/rooms?capabilities=1',
  origin: 'http://127.0.0.1:' + site,
});
const old = gate(4692, 4691), stage = gate(4695, 4696);
const peers = [];

async function caps(profile, code = '') {
  const suffix = code ? '&room=' + encodeURIComponent(code) : '';
  const response = await fetch(profile.rooms + suffix, {
    headers:{Origin:profile.origin}, signal:AbortSignal.timeout(5000),
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), profile.origin);
  return response.json();
}

async function open(profile, version, code) {
  const url = new URL(profile.endpoint);
  if (code) url.searchParams.set('room', code);
  if (version) url.searchParams.set('mapVersion', version);
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, {origin:profile.origin, handshakeTimeout:10000});
    socket.once('error', reject);
    peers.push(socket);
    const timeout = setTimeout(() => reject(new Error('No admission response')), 12000);
    socket.once('open', () => socket.send(JSON.stringify({type:'enter', mode:'hunt', version, code})));
    socket.on('message', bytes => {
      const result = JSON.parse(bytes);
      if (!['welcome','error'].includes(result.type)) return;
      clearTimeout(timeout);
      resolve(result);
    });
    socket.once('close', () => {
      clearTimeout(timeout);
      reject(new Error('Socket closed before admission response'));
    });
  });
}

try {
  assert.equal((await caps(old)).mapVersion, legacy);
  const stageCaps = await caps(stage);
  assert.equal(stageCaps.mapVersion, current);
  assert.deepEqual(stageCaps.mapVersions, [current], 'Stage advertises only the separate RC07 map');
  const ownerOld = await open(old, legacy);
  assert.equal(ownerOld.type, 'welcome');
  const owner = await open(stage, current);
  assert.equal(owner.type, 'welcome');
  assert.equal((await caps(stage, owner.code)).roomMapVersion, current);
  assert.equal((await caps(old, owner.code)).roomMapVersion, null, 'Godot code is not moved into legacy storage');
  assert.equal((await caps(stage, ownerOld.code)).roomMapVersion, null, 'Old code is not moved into stage storage');
  assert.equal((await open(stage, legacy)).error, 'room-version');
  const guestStage = await open(stage, current, owner.code);
  assert.equal(guestStage.code, owner.code);
  const guestOld = await open(old, legacy, ownerOld.code);
  assert.equal(guestOld.code, ownerOld.code);
  console.log('Stage-only RC07 authority and legacy rooms stay independently joinable; versions and directories are isolated.');
} finally {
  for (const socket of peers) {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send('{"type":"leave"}');
      socket.close();
    } else if (socket.readyState === WebSocket.CONNECTING) {
      socket.close();
    }
  }
}
