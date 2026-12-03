import {Peer} from 'peerjs';
import {readArenaCollision} from '../arena-collision.js';
import {createArenaRoomRules} from '../room-arena.js';
import {createRoomHub, snapshotInterval} from '../room-hub.js';
import {compactSnapshots, createSnapshotReader} from '../room-snapshots.js';
import {createRoomMessageHandler} from '../room-socket.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const encoder = new TextEncoder();

async function until(check, description, limit = 15000) {
  const deadline = performance.now() + limit;
  while (!check()) {
    if (performance.now() > deadline) throw new Error('Timed out waiting for ' + description);
    await wait(15);
  }
}

window.measureRoom = async ({transport, count, endpoint, brokerPort, version}) => {
  const cleanups = [];
  const clients = [];
  let hostTickMs = 0;
  let hostTicks = 0;
  function peer(handlers) {
    const instance = new Peer({host: '127.0.0.1', port: brokerPort, path: '/', secure: false,
      config: {iceServers: []}});
    cleanups.push(() => instance.destroy());
    handlers?.(instance);
    return new Promise((resolve, reject) => {
      instance.on('open', () => resolve(instance));
      instance.on('error', reject);
    });
  }

  try {
    let host;
    if (transport === 'peerjs') {
      const response = await fetch('/arena.bin');
      if (!response.ok) throw new Error('Missing arena collision');
      const {arena, hit} = readArenaCollision(await response.arrayBuffer(), version);
      const hub = createRoomHub({mapVersion: version, modes: {chaos: createArenaRoomRules('chaos', arena, hit)}});
      host = await peer(instance => instance.on('connection', channel => {
        const socket = {
          get readyState() { return channel.open ? 1 : 3; },
          get bufferedAmount() { return channel.dataChannel?.bufferedAmount ?? 0; },
          send: text => channel.send(text),
          close: () => channel.close(),
        };
        channel.on('data', createRoomMessageHandler(hub, socket));
        channel.on('close', () => hub.drop(socket));
      }));
      const ticks = setInterval(() => {
        const before = performance.now();
        hub.tick();
        hostTickMs += performance.now() - before;
        hostTicks++;
      }, snapshotInterval);
      cleanups.push(() => clearInterval(ticks));
    }

    async function connect(code, ticket) {
      const client = {received: 0, sent: 0, latency: [], snapshots: 0};
      const read = createSnapshotReader();
      function receive(data) {
        client.received += encoder.encode(data).byteLength;
        const frame = JSON.parse(data);
        if (frame.type === 'welcome') client.welcome = frame;
        if (frame.type === 'error') client.error = frame.error;
        if (frame.type === 'snapshot') { client.snapshot = read(frame); client.snapshots++; }
        if (frame.type === 'pong') client.latency.push(performance.now() - frame.time);
      }
      let send;
      if (host) {
        const instance = await peer();
        const channel = instance.connect(host.id, {reliable: true, serialization: 'raw'});
        channel.on('data', receive);
        client.close = () => channel.close();
        send = text => channel.send(text);
        await until(() => channel.open, 'WebRTC channel');
      } else {
        const url = new URL(endpoint);
        if (code) url.searchParams.set('room', code);
        const socket = new WebSocket(url);
        socket.onmessage = event => receive(event.data);
        client.close = () => socket.close();
        send = text => socket.send(text);
        await until(() => socket.readyState === 1, 'WebSocket');
      }
      cleanups.push(client.close);
      client.send = command => {
        const text = JSON.stringify(command);
        client.sent += encoder.encode(text).byteLength;
        send(text);
      };
      client.send({type: 'enter', version, mode: 'chaos', code, ticket, format: compactSnapshots});
      await until(() => client.welcome || client.error, 'room admission');
      if (client.error) throw new Error(client.error);
      return client;
    }

    const joining = performance.now();
    clients.push(await connect());
    const {code, ticket, id} = clients[0].welcome;
    clients.push(...await Promise.all(Array.from({length: count - 1}, () => connect(code))));
    const joinMs = performance.now() - joining;
    await until(() => clients[0].snapshot?.players.length === count, 'complete roster');
    clients[0].send({type: 'start'});
    await until(() => clients.every(client => client.snapshot?.game.phase === 'loading'), 'loading');
    clients.forEach(client => client.send({type: 'ready', round: 1}));
    try {
      await until(() => clients.every(client => client.snapshot?.game.phase === 'round'), 'round start');
    } catch (error) {
      const phases = clients.map(client => [client.snapshot?.game.phase, client.error]);
      throw new Error(error.message + ' ' + JSON.stringify(phases));
    }

    const snapshotRates = clients.map(client => client.snapshots);
    const traffic = clients.map(client => client.received + client.sent);
    const startTickMs = hostTickMs, startTicks = hostTicks;
    const start = performance.now();
    let steps = 0;
    while (performance.now() - start < 4000) {
      for (const client of clients) {
        const spawn = client.snapshot?.game.spawn;
        if (spawn) client.send({type: 'pose', pose: [spawn[0], spawn[1], spawn[2], spawn[3] + Math.sin(steps / 15)]});
        if (steps % 10 === 0) client.send({type: 'ping', time: performance.now()});
      }
      steps++;
      await wait(50);
    }
    const elapsed = (performance.now() - start) / 1000;
    const meanTick = (hostTickMs - startTickMs) / (hostTicks - startTicks);
    const latencies = clients.flatMap(client => client.latency).sort((a, b) => a - b);
    const payloadsPerSecond = clients.map((client, i) => (client.received + client.sent - traffic[i]) / elapsed);
    const minSnapshotsPerSecond = Math.min(...clients.map((client, i) => (client.snapshots - snapshotRates[i]) / elapsed));

    clients[0].close();
    await until(() => clients[1].snapshot?.owner !== id, 'lobby control handoff');
    const reconnecting = performance.now();
    const returned = await connect(code, ticket);
    await until(() => returned.snapshot?.game.phase === 'round', 'resumed round');
    if (returned.welcome.id !== id || returned.snapshot.game.team !== 'blue') throw new Error('Room state was lost');
    const reconnectMs = performance.now() - reconnecting;
    clients.slice(1).concat(returned).forEach(client => client.send({type: 'leave'}));
    await wait(150);
    return {transport, count, joinMs: Math.round(joinMs), rttP95Ms: Number(latencies[Math.ceil(latencies.length * .95) - 1].toFixed(1)),
      peerPayloadKiBs: Number((Math.max(...payloadsPerSecond) / 1024).toFixed(2)),
      hostPayloadKiBs: host ? Number((payloadsPerSecond.reduce((sum, bytes) => sum + bytes, 0) / 1024).toFixed(2)) : null,
      minSnapshotsHz: Number(minSnapshotsPerSecond.toFixed(1)), reconnectMs: Math.round(reconnectMs),
      hostTickMeanMs: host ? Number(meanTick.toFixed(3)) : null};
  } finally {
    cleanups.reverse().forEach(close => close());
  }
};
