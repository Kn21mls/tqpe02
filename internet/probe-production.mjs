import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import WebSocket from 'ws';
import {probeCapabilities, publicOrigins, requireOperators} from './probe-capabilities.mjs';
import {probeRC07} from './probe-rc07.mjs';

const {version} = JSON.parse(await readFile('internet/assets/pin.json', 'utf8'));
const config = JSON.parse(await readFile('dist/room-service.json', 'utf8'));
const {socketURL} = config;
const origins = publicOrigins;

async function verifyChaosRules(host, guest) {
  async function until(predicate, detail) {
    const deadline = performance.now() + 15_000;
    while (!predicate()) {
      if (performance.now() >= deadline) throw new Error(detail);
      await wait(50);
    }
  }
  const send = (peer, packet) => peer.socket.send(JSON.stringify(packet));
  await until(() => host.snapshot?.players.length === 2, 'Private Chaos room did not assemble');
  send(host, {type:'start'});
  await until(() => [host, guest].every(peer => peer.snapshot?.game.phase === 'loading'), 'Private Chaos room did not enter loading');
  const round = host.snapshot.game.round;
  for (const peer of [host, guest]) send(peer, {type:'ready', round});
  await until(() => [host, guest].every(peer => peer.snapshot?.game.phase === 'round'), 'Private Chaos room did not start');
  await until(() => host.snapshot?.game.shoveAvailable === true, 'Worker is missing authoritative player shove in Chaos');
  assert.notEqual(guest.snapshot.game.shoveAvailable, true, 'Legacy client was offered player shove');
  assert.ok(!host.snapshot.game.shoveTargets?.includes(guest.welcome.id), 'Legacy client was exposed as a shove target');
}

async function join(origin, sockets, {code, mode = 'hunt', modern = false} = {}) {
  const url = new URL(socketURL);
  if (code) url.searchParams.set('room', code);
  const socket = new WebSocket(url, {origin, handshakeTimeout: 15000});
  sockets.push(socket);
  const peer = {socket};
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => socket.close(), 22000);
    function fail(error) { clearTimeout(timeout); reject(error); }
    socket.once('error', fail);
    socket.once('close', () => fail(new Error('Room socket closed before welcome')));
    socket.once('open', () => socket.send(JSON.stringify({type:'enter', version, code, mode, ...(modern ? {shove:true, bodyCarry:true} : {})})));
    socket.on('message', data => {
      const frame = JSON.parse(data);
      if (frame.type === 'error') fail(new Error(frame.error));
      if (frame.type === 'welcome') { clearTimeout(timeout); peer.welcome = frame; resolve(peer); }
      if (frame.type === 'snapshot') peer.snapshot = frame;
    });
  });
}

for (let attempt = 1; ; attempt++) {
  const sockets = [];
  try {
    requireOperators(await probeCapabilities(config));
    const owner = await join(origins[0], sockets);
    const guest = await join(origins[1], sockets, {code:owner.welcome.code});
    assert.equal(guest.welcome.code, owner.welcome.code);
    assert.notEqual(guest.welcome.id, owner.welcome.id);
    const chaos = await join(origins[0], sockets, {mode:'chaos', modern:true});
    const legacy = await join(origins[0], sockets, {mode:'chaos', code:chaos.welcome.code});
    assert.equal(legacy.welcome.code, chaos.welcome.code);
    await verifyChaosRules(chaos, legacy);
    console.log('Production Worker admitted both public origins and enabled shove only for a modern client in private Chaos.');
    break;
  } catch (error) {
    if (attempt === 3) throw error;
    console.log('Waiting for the new Worker deployment to become available.');
  } finally {
    for (const socket of sockets) {
      if (socket.readyState === WebSocket.OPEN) socket.send('{"type":"leave"}');
      socket.close();
    }
  }
  await wait(5000);
}

// The deployed configuration declares whether this release must enable new
// RC07 rooms; a missing capability then fails the deployment smoke check.
const workerConfig = await readFile('internet/wrangler.production.toml', 'utf8');
const rc07Required = /^RC07_ROOMS\s*=\s*"1"\s*$/m.test(workerConfig);
const tested = await probeRC07({origin:origins[0], endpoint:socketURL,
  skipDisabled:!rc07Required, allModes:rc07Required});
if (!tested) console.log('RC07 authority capability is disabled; only legacy production room admission verified.');

if (/^V108_ROOMS\s*=\s*"1"\s*$/m.test(workerConfig)) {
  const {version} = JSON.parse(await readFile(new URL('./assets/pin-v108.json', import.meta.url)));
  await probeRC07({origin:origins[0], endpoint:socketURL, map:version});
}
