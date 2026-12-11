// Normal private-room wire smoke on a local authority, not a rendered test.
// Defaults to local Workerd. For LAN pass the same site's /api/lan/socket.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import WebSocket from 'ws';

const [site = 'http://127.0.0.1:4691', address = 'ws://127.0.0.1:4692/socket'] = process.argv.slice(2);
const origin = new URL(site);
const socketURL = new URL(address);
assert.ok(origin.hostname === '127.0.0.1' && origin.protocol === 'http:' && origin.href === origin.origin + '/');
assert.ok(socketURL.hostname === '127.0.0.1' && socketURL.protocol === 'ws:' &&
  ['/socket','/api/lan/socket'].includes(socketURL.pathname) && !socketURL.search && !socketURL.hash);
const {version} = JSON.parse(await readFile(new URL('../dist/school-map.json', import.meta.url)));
const clients = [];
const caps = {panelRepair:true,huntLid:true,huntTasks:true,seekTools:true};

async function until(check, label, timeout = 22_000) {
  const deadline = performance.now() + timeout;
  while (performance.now() < deadline) {
    const failure = clients.find(client => client.failed)?.failed;
    if (failure) throw new Error(failure);
    const value = check();
    if (value) return value;
    await wait(40);
  }
  throw new Error('Timed out waiting for '+label);
}
const send = (peer, packet) => peer.socket.send(JSON.stringify(packet));
async function join(mode, code, modern) {
  const url = new URL(socketURL);
  if (code) url.searchParams.set('room',code);
  const peer = {socket:new WebSocket(url,{origin:origin.origin,handshakeTimeout:5000})};
  clients.push(peer);
  peer.socket.on('open', () => send(peer,{type:'enter',mode,version,...(code ? {code} : {}),...(modern ? caps : {})}));
  peer.socket.on('error', error => { peer.failed = error.message; });
  peer.socket.on('message', data => {
    const packet = JSON.parse(data.toString());
    if (packet.type === 'error') peer.failed = packet.error;
    if (packet.type === 'welcome') peer.welcome = packet;
    if (packet.type === 'snapshot') peer.snapshot = packet;
  });
  await until(() => peer.welcome,'welcome');
  return peer;
}

async function verify(mode, modernGuest) {
  const host = await join(mode, null, true);
  const guest = await join(mode, host.welcome.code, modernGuest);
  await until(() => host.snapshot?.players.length === 2, 'mixed or modern roster');
  send(host,{type:'start'});
  const pair = [host,guest];
  await until(() => pair.every(peer=>peer.snapshot?.game.phase === 'loading'),'loading');
  for (const peer of pair) send(peer,{type:'ready',round:peer.snapshot.game.round});
  await until(() => pair.every(peer=>peer.snapshot?.game.phase === 'round'),'active round');
  const games = pair.map(peer=>peer.snapshot.game);
  if (mode === 'hunt') {
    assert.ok(games.every(game=>game.huntTaskSet === (modernGuest ? 1 : undefined)));
  } else {
    const seeker = games.find(game=>game.role==='seeker');
    const hider = games.find(game=>game.role==='hider');
    assert.ok(seeker && hider);
    assert.equal(seeker.seekInspect, modernGuest ? true : undefined);
    assert.equal(hider.seekDecoy, modernGuest ? true : undefined);
    assert.equal(seeker.seekDecoy,undefined);
    assert.equal(hider.seekInspect,undefined);
  }
  return {mode,modernGuest,active:true,expanded:modernGuest};
}

try {
  const checks = await Promise.all(['hunt','seek'].flatMap(mode=>[false,true].map(modern=>verify(mode,modern))));
  console.log(JSON.stringify({endpoint:socketURL.pathname,map:version,checks},null,2));
} finally {
  for (const peer of clients) {
    if (peer.socket.readyState === WebSocket.OPEN) {
      send(peer,{type:'leave'});
      peer.socket.close();
    } else if (peer.socket.readyState === WebSocket.CONNECTING) peer.socket.terminate();
  }
}
