// Synthetic loopback acceptance, not a browser, human or Internet test.
// No room-state writes: two real websocket clients use the ordinary room
// socket, command, pose, snapshot, ticket and map-collision paths.
// node tools/check-recovery-door-traversal.mjs [--legacy] [--zones]
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {Matrix4, Vector3} from 'three';
import {WebSocket, WebSocketServer} from 'ws';
import {readFile} from 'node:fs/promises';
import {readArenaMap, describeSchool, buildAuthorityNavigation} from './export_arena_collision.js';
import {buildZoneArena} from './arena-zones.js';
import {createHash} from 'node:crypto';
import {fitLegacyDoors} from './legacy-room-doors.js';
import {loadMapCollision} from './check_map_geometry.js';
import {readSchoolInteractions, schoolInteractionsURL} from './school-map-cache.js';
import {makeArenaNavigation, navigationURL, readArenaNavigation} from '../arena-navigation.js';
import {createRoomHub, snapshotInterval} from '../room-hub.js';
import {createRoomMessageHandler, roomMessageLimit} from '../room-socket.js';
import {createArenaRoomRules} from '../room-arena.js';

async function legacyScenario() {
  const {map, bytes} = await readArenaMap(false);
  const {hit, doors, meshes} = await loadMapCollision(bytes, {extended:true});
  const asset = async url => JSON.parse(await readFile(new URL('../dist/' + url, import.meta.url)));
  const arena = readArenaNavigation(await asset(navigationURL(map)), map, hit);
  const packed = readSchoolInteractions(await asset(schoolInteractionsURL(map)), map);
  const interactions = fitLegacyDoors(map, packed, doors);
  const distance = row => new Vector3(...row.center).distanceToSquared(arena.first.position);
  const fitted = interactions.doors.filter((d,i) => d !== packed.doors[i]);
  const nearest = fitted.sort((a,b) => distance(a) - distance(b))[0];
  assert.ok(nearest, 'no diagonal Legacy door for this map');
  return {map, arena, hit, interactions, pair:[nearest], doors, meshes};
}

async function rc07Scenario() {
  const {map, bytes} = await readArenaMap(true);
  const {hit, doors, meshes, sourceMeshes} = await loadMapCollision(bytes, {extended:true,room305:true,rc07:true});
  const arena = buildAuthorityNavigation(map, {meshes,doors}, true).arena;
  const interactions = describeSchool({meshes,doors,hit,sourceMeshes});
  return {map,arena,hit,interactions,doors,meshes};
}

const legacy = process.argv.includes('--legacy');
const data = await (legacy ? legacyScenario() : rc07Scenario());
const {map, arena, hit, interactions} = data;
const pair = data.pair ?? interactions.doors.filter(d => d.pair);
const [door, sister=door] = pair;
if (!legacy) {
  assert.equal(pair.length, 2);
  assert.equal(door.pair, sister.key);
  assert.equal(sister.pair, door.key);
}
const middle = new Vector3(...door.center).lerp(new Vector3(...sister.center), .5);
const normal = new Vector3(0, 0, 1).transformDirection(new Matrix4().fromArray(door.matrix));
const down = new Vector3(0, -1, 0);
function gate(distance) {
  const p = middle.clone().addScaledVector(normal, distance);
  const floor = hit(p, down, 1.4);
  assert.ok(floor, 'no floor at the fitted gate');
  return floor.point.clone();
}

const nearest = p => arena.nodes.reduce((a,b) =>
  a.position.distanceToSquared(p) <= b.position.distanceToSquared(p) ? a : b);
const route = [1, -1].map(sign => {
  const approach = gate(sign * 1.34);
  const path = arena.route(arena.first, nearest(approach)).map(n => n.position);
  if (!path.length || path.at(-1).distanceTo(approach) >= .6) return null;
  return {sign, path: [arena.first.position, ...path, approach]};
}).filter(Boolean).sort((a,b) => a.path.length - b.path.length)[0];
assert.ok(route, 'no supported approach to the expected gate');
const {sign, path} = route;
// Follow the identical path on both profiles, including the closed door.
// Never bypass a missing cell by asking a different graph to reroute us.
const useZones = process.argv.includes('--zones');
const zones = useZones ? buildZoneArena(map, arena, data.meshes, data.doors) : arena;
const zoneRevision = useZones ? createHash('sha256')
  .update(JSON.stringify(makeArenaNavigation(map, zones, zones.first.position))).digest('hex') : undefined;
const hub = createRoomHub({mapVersion: map.version, zoneRevision,
  modes: {chaos: createArenaRoomRules('chaos', zones, hit, interactions)}});
const wss = new WebSocketServer({host: '127.0.0.1', port: 0, maxPayload: roomMessageLimit});
wss.on('connection', socket => {
  const receive = createRoomMessageHandler(hub, socket);
  socket.on('message', (data, binary) => receive(binary ? null : data.toString()));
  socket.on('close', () => hub.drop(socket));
});
await once(wss, 'listening');
const timer = setInterval(() => hub.tick(), snapshotInterval);
async function wait(read, message) {
  const until = performance.now() + 1800;
  while (performance.now() < until) {
    const result = read();
    if (result) return result;
    await delay(8);
  }
  assert.fail(message);
}

async function join(code, ticket) {
  const socket = new WebSocket('ws://127.0.0.1:' + wss.address().port);
  const peer = {socket, send: frame => socket.send(JSON.stringify(frame))};
  socket.on('message', raw => {
    const packet = JSON.parse(raw);
    if (packet.type === 'snapshot') peer.snapshot = packet;
    if (packet.type === 'welcome') peer.welcome = packet;
    if (packet.type === 'command-ack') peer.ack = packet;
  });
  await once(socket,'open');
  peer.send({type:'enter', mode:'chaos', version:map.version, zoneRevision, code, ticket, commandAcks:true});
  await wait(() => peer.welcome && peer.snapshot, 'join');
  return peer;
}

let steps = 0, metres = 0;
try {
  const host = await join();
  let guest = await join(host.welcome.code);
  const peers = () => [host,guest];
  const {id} = host.welcome;
  const at = (peer,p) => {
    const pose = peer.snapshot.players.find(player => player.id === id)?.pose;
    return pose && new Vector3(...pose).distanceTo(p) < .002;
  };
  const seen = p => peers().every(peer => at(peer,p));
  let last = path[0], seq = 0;
  assert.ok(new Vector3(...host.snapshot.game.lobbySpawn).distanceTo(last) < .002);
  guest.send({type:'pose', pose:guest.snapshot.game.lobbySpawn});
  host.send({type:'pose', pose:host.snapshot.game.lobbySpawn});
  await wait(() => seen(last), 'initial spawn');
  async function walk(target) {
    const start = last;
    const n = Math.ceil(start.distanceTo(target) / .26);
    for (let i=1; i<=n; i++) {
      const next = start.clone().lerp(target, i/n);
      await delay(70);
      host.send({type:'pose', pose:[...next, 0]});
      await wait(() => seen(next), 'authority did not accept step ' + (steps+1));
      steps++;
      metres += last.distanceTo(next);
      last = next;
    }
  }
  async function turn(key,side,accepted,revision) {
    await delay(155);
    host.send({type:'door', key, side, round:0, seq:++seq});
    await wait(() => host.ack?.seq === seq, 'missing door acknowledgment');
    assert.equal(host.ack.accepted, accepted, 'unexpected result on door attempt ' + seq);
    await wait(() => peers().every(p => p.snapshot.game.schoolRevision === revision), 'door revision mismatch');
    const open = host.snapshot.game.doorsOpen;
    assert.deepEqual(open, guest.snapshot.game.doorsOpen);
    if (revision % 2) {
      const expected = revision === 1 ? sign : -sign;
      assert.equal(new Map(open).get(door.key), expected);
      assert.equal(open.length, pair.length);
      if (!legacy) assert.equal(new Map(open).get(sister.key), -expected);
    } else assert.equal(open.length, 0);
  }

  for (const target of path.slice(1)) await walk(target);
  await walk(gate(sign*.4));
  // With 250 ms available this attempted crossing is well below speed limits.
  await delay(250);
  const oldTick = host.snapshot.tick;
  host.send({type:'pose', pose:[...gate(-sign*.4),0]});
  await wait(() => peers().every(p => p.snapshot.tick > oldTick), 'closed-door update');
  assert.ok(seen(last), 'crossed a shut door');
  await turn(door.key, -sign, false, 0);
  await turn(door.key, sign, true, 1);
  const returning = guest.welcome;
  guest.socket.close();
  await once(guest.socket,'close');
  guest = await join(returning.code,returning.ticket);
  assert.equal(guest.welcome.id, returning.id);
  assert.deepEqual(guest.snapshot.game.doorsOpen, host.snapshot.game.doorsOpen);
  await walk(gate(-sign*.40));
  await turn(sister.key, sign, false, 1);
  await walk(gate(-sign*1.34));
  await turn(sister.key, sign, true, 2);
  await turn(sister.key, legacy ? -sign : sign, true, 3);
  await walk(gate(sign*1.34));
  await turn(door.key, sign, true, 4);
  for (const point of path.slice(0,-1).reverse()) await walk(point);
  assert.ok(seen(path[0]));
  console.log({map:map.version, profile:useZones ? 'zones' : 'classic', zoneRevision, nodes:zones.nodes.length,
    transport:'ws loopback', mode:'chaos wait', observers:2,
    acceptedSteps:steps, travelledMetres:metres.toFixed(2), blockedCrossings:1,
    blockedSwings:2, acceptedSwings:4, ticketRejoins:1, returnedToSpawn:true});
} finally {
  clearInterval(timer);
  for (const socket of wss.clients) socket.terminate();
  wss.close();
}
