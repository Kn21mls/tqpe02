import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import WebSocket from 'ws';
import {pathToFileURL} from 'node:url';

const legacy = JSON.parse(await readFile(new URL('./assets/pin.json',import.meta.url))).version;
const rc07 = JSON.parse(await readFile(new URL('./assets/pin-rc07.json',import.meta.url))).version;

export async function probeRC07({origin, endpoint, lan = false, skipDisabled = false, allModes = true, map = rc07}) {
  const sockets = [];
  const listing = new URL(lan ? '/api/lan/rooms' : '/rooms', endpoint);
  listing.protocol = listing.protocol === 'wss:' ? 'https:' : 'http:';
  listing.searchParams.set('capabilities', '1');
  async function identify(code) {
    const url = new URL(listing);
    if (code) url.searchParams.set('room', code);
    const response = await fetch(url, {headers:{Origin:origin}, signal:AbortSignal.timeout(5000)});
    assert.equal(response.status, 200);
    if (!lan) assert.equal(response.headers.get('access-control-allow-origin'), origin);
    return response.json();
  }
  async function until(predicate, what, timeout = 16000) {
    const deadline = performance.now() + timeout;
    while (performance.now() < deadline) {
      if (predicate()) return;
      await wait(35);
    }
    throw new Error('Timed out: ' + what);
  }
  const send = (peer, data) => peer.socket.send(JSON.stringify(data));
  async function enter({code, ticket, mode = 'hunt', version = map, query, expectedError} = {}) {
    const url = new URL(endpoint);
    if (code && !lan) url.searchParams.set('room', code);
    if (query && !lan) url.searchParams.set('mapVersion', query);
    const peer = {socket:new WebSocket(url,{origin, handshakeTimeout:30000})};
    sockets.push(peer.socket);
    peer.socket.on('message', bytes => {
      const packet = JSON.parse(bytes);
      if (packet.type === 'welcome') peer.welcome = packet;
      if (packet.type === 'snapshot') peer.snapshot = packet;
      if (packet.type === 'error') peer.error = packet.error;
    });
    await once(peer.socket,'open');
    send(peer,{type:'enter',code,ticket,mode,version});
    await until(() => peer.welcome || peer.error, 'admission');
    if (expectedError) assert.equal(peer.error, expectedError);
    else {
      assert.equal(peer.error, undefined);
      if (code) assert.equal(peer.welcome.code, code);
    }
    return peer;
  }
  async function finish(peer) {
    if (peer.socket.readyState !== WebSocket.OPEN) return;
    const closed = once(peer.socket, 'close');
    send(peer, {type:'leave'});
    await closed;
  }
  try {
    const caps = await identify();
    if (skipDisabled && !caps.mapVersions?.includes(map)) return false;
    assert.ok(caps.mapVersions?.includes(map), 'Requested map authority not advertised');
    assert.equal(caps.mapVersion, lan ? map : legacy);
    let old;
    if (!lan) {
      old = await enter({version:legacy});
      assert.equal((await identify(old.welcome.code)).roomMapVersion,legacy);
    }
    for (const mode of allModes ? ['hunt','chaos','seek','operators'] : ['chaos']) {
      const owner = await enter({mode,query:map});
      const code = owner.welcome.code;
      assert.equal((await identify(code)).roomMapVersion,map);
      const guest = await enter({code,mode}); // worker derives trusted version from room code even without query
      if (mode === 'hunt') {
        await enter({code,version:legacy,expectedError:'room-version'});
        if (!lan) await enter({code,query:legacy,expectedError:'room-version'});
      }
      const peers = [owner,guest];
      await until(() => peers.every(peer => peer.snapshot?.players.length === 2), mode + ' roster');
      send(owner,{type:'start'});
      if (mode !== 'operators') {
        await until(() => peers.every(peer => peer.snapshot?.game.phase === 'loading'), mode + ' readiness');
        for (const peer of peers) send(peer,{type:'ready', round:owner.snapshot.game.round});
      }
      await until(() => peers.every(peer => peer.snapshot?.game.phase === 'round'), mode + ' opening round');
      await Promise.all(peers.map(finish));
      console.log((lan ? 'LAN' : 'Worker') + ': ' + (map === rc07 ? 'RC07' : 'v108') + ' ' + mode + ' admitted both clients and started a round.');
    }
    if (old) {
      const joinOld = await enter({code:old.welcome.code,version:legacy});
      assert.equal(joinOld.welcome.code,old.welcome.code);
      await Promise.all([old,joinOld].map(finish));
      console.log('Legacy room code stayed joinable through the current map rounds.');
    }
    return true;
  } finally {
    for (const socket of sockets) {
      if (socket.readyState === WebSocket.OPEN) socket.send('{"type":"leave"}');
      socket.close();
    }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const v108 = process.argv.includes('--v108');
  const map = v108 ? JSON.parse(await readFile(new URL('./assets/pin-v108.json',import.meta.url))).version : rc07;
  const [origin = 'http://127.0.0.1:4691', endpoint = 'ws://127.0.0.1:4692/socket'] = process.argv.slice(2).filter(arg => arg !== '--v108');
  await probeRC07({origin, endpoint, map, lan:new URL(endpoint).pathname === '/api/lan/socket'});
}
