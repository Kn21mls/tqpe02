import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {createRoomHub} from '../room-hub.js';
import {readRoomService} from '../room-service.js';
import {loadZoneNavigation} from '../arena-navigation.js';
import {createZoneStep, surfaceZone, buildZoneArena} from '../tools/arena-zones.js';

const version = 'a'.repeat(64), sha256 = 'b'.repeat(64);
const map = {version, geometry: {sha256}};
const data = JSON.stringify({
  format:1, version, geometrySha256:sha256, origin:[0,0,0], tile:.5,
  nodes:[0,1,2,3].map(x => [x,0,x*.5,0,0]), links:[[1],[0,2],[1,3],[2]], tasks:[1,2,3], hunter:3,
});
const zoneRevision = createHash('sha256').update(data).digest('hex');

test('profile is LAN-only; malformed LAN opt-in cannot silently load classic navigation', () => {
  const base = 'http://localhost:4682';
  const config = {protocol:1, kind:'lan', base, modes:['hunt'], socketURL:'ws://localhost:4682/rooms'};
  assert.equal(readRoomService(config, base).zoneRevision, undefined);
  assert.equal(readRoomService({...config, zoneRevision}, base).zoneRevision, zoneRevision);
  assert.equal(readRoomService({...config, zoneRevision:'unknown'}, base), null);
  assert.equal(readRoomService({...config, kind:'online', zoneRevision}, base).zoneRevision, undefined);
  assert.throws(() => buildZoneArena(map), /Unknown zone geometry/);
});

test('neither old clients nor a stale reconnect can enter a zoned host', () => {
  const hub = createRoomHub({mapVersion:version, zoneRevision, modes:{}});
  const errors = [];
  const socket = {readyState:1, bufferedAmount:0, send:text => errors.push(JSON.parse(text).error)};
  const enter = {type:'enter', mode:'operators', version};
  hub.receive(socket, enter);
  hub.receive(socket, {...enter, code:'ABCDEF1234', ticket:'old', zoneRevision:sha256});
  hub.receive(socket, {...enter, zoneRevision});
  assert.deepEqual(errors, ['room-version', 'room-version', 'room-mode']);
  assert.equal(hub.rooms.size, 0);
});

test('only the paired geometry and the exact bytes satisfy zone discovery', async () => {
  const request = async url => {
    assert.equal(url, '/api/lan/navigation/' + zoneRevision);
    return new Response(data, {headers:{'X-Nis-Zones':zoneRevision}});
  };
  const graph = await loadZoneNavigation(map, () => null, zoneRevision, request);
  assert.equal(graph.nodes.length, 4);
  await assert.rejects(loadZoneNavigation(map, null, 'bad', request), /Invalid LAN zone/);
  await assert.rejects(loadZoneNavigation({...map, version:sha256}, null, zoneRevision, request), /Invalid school/);
  await assert.rejects(loadZoneNavigation(map, null, zoneRevision, async () => new Response(data)), /Invalid LAN zone/);
  if (globalThis.crypto?.subtle) await assert.rejects(loadZoneNavigation(map, null, zoneRevision,
    async () => new Response(data + ' ', {headers:{'X-Nis-Zones':zoneRevision}})), /Invalid LAN zone/);
});

test('a valid destination cannot bridge a gap, excluded floor or unsupported storey', () => {
  const arena = {contains:(x,z,h) => x <= 2 && x >= 0 && h === 0};
  const base = {contains:x => x < .3};
  const hit = name => ({point:{y:0}, object:{material:{name}}});
  const floor = hit('floor_f2');
  assert.equal(surfaceZone(floor), 'gallery');
  assert.equal(surfaceZone(hit('roof')), undefined);
  const check = obstruction => createZoneStep(arena, base, ({x}) => x > .8 && x < 1.2 ? obstruction : floor);
  assert.equal(check(floor)([0,0,0], [2,0,0], 0), true);
  assert.equal(check(floor)([0,0,0], [2,1.8,0], 0), false);
  assert.equal(check(floor)([0,0,0], [2,0,0], 4), false);
  assert.equal(check(floor)([0,0,0], [2.3,0,0], 0), false);
  assert.equal(check(null)([0,0,0], [2,0,0], 0), false);
  assert.equal(check(hit('roof'))([0,0,0], [2,0,0], 0), false);
});
