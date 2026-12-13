import assert from 'node:assert/strict';
import test from 'node:test';
import {chaosBearing} from '../chaos-delivery.js';
import {createObstacleTrial, findObstacleCourse, obstacleRecordKey, readObstacleBest} from '../obstacle-course.js';

const start = [20, 4, 12];
const flat = point => point[1];
const gates = findObstacleCourse(start, 0, flat, () => true);
const air = {grounded: false, valid: true}, floor = {grounded: true, valid: true};
const above = p => [p[0], p[1] + .28, p[2]];

function complete(run, startAt) {
  assert.equal(run.update(startAt + 800, gates[0].position, floor), true);
  assert.equal(run.update(startAt + 1200, above(gates[1].position), air), true);
  assert.equal(run.update(startAt + 1800, gates[2].position, floor), true);
}

test('course probes floor and reachability before exposing all three markers', () => {
  assert.ok(gates.length === 3);
  assert.deepEqual(gates.map(gate => gate.jump), [false, true, false]);
  assert.notEqual(gates[0].position[0], start[0]);
  assert.notEqual(gates[0].position[0], gates[1].position[0]);
  assert.ok(gates[2].position[2] < start[2] - 6);
  assert.equal(findObstacleCourse(start, 0, () => Infinity, () => true), null);
  assert.equal(findObstacleCourse(start, 0, p => p[1] + .3, () => true), null);
  assert.equal(findObstacleCourse(start, 0, flat, (_, __, jump) => !jump), null);
  const turn = findObstacleCourse(start, 0, flat, (_, to) => to[0] < start[0] - .2);
  assert.ok(turn?.[2].position[0] < start[0] - 6);
});

test('gates must be taken in order, on the same floor, with a real jump for gate 2', () => {
  const run = createObstacleTrial(gates, 'map-A', 10_000, () => null);
  assert.equal(run.update(10_005, gates[2].position, floor), false);
  assert.equal(run.update(10_005, above(gates[0].position), air), false);
  assert.equal(run.update(10_100, gates[0].position, floor), true);
  assert.equal(run.update(10_200, gates[1].position, floor), false);
  assert.equal(run.update(10_200, gates[1].position, air), false);
  assert.equal(run.update(10_800, above(gates[1].position), air), true);
  assert.equal(run.update(11_200, gates[2].position, floor), true);
  assert.deepEqual(run.state, {phase: 'finished', next: 3, total: 3, elapsed: 1200, best: 1200});
  assert.equal(run.update(13_000, gates[2].position, floor), false);
});

test('records persist by map and route and a slower tab cannot overwrite a better time', () => {
  const state = new Map();
  const storage = () => ({getItem: key => state.get(key), setItem: (key, value) => state.set(key, value)});
  const slow = createObstacleTrial(gates, 'map-A', 1_000, storage);
  const key = obstacleRecordKey('map-A', gates);
  state.set(key, '900');
  assert.equal(readObstacleBest('map-A', gates, undefined, storage), 900);
  assert.equal(readObstacleBest('map-A', gates, start, storage), null);
  assert.equal(readObstacleBest('map-B', gates, undefined, storage), null);
  assert.equal(readObstacleBest('map-A', gates, undefined, () => { throw Error('disabled'); }), null);
  complete(slow, 1_000);
  assert.equal(slow.state.best, 900);
  assert.equal(state.get(key), '900');
  const newMap = createObstacleTrial(gates, 'map-B', 10_000, storage);
  complete(newMap, 10_000);
  assert.equal(newMap.state.best, 1800);
  assert.equal(createObstacleTrial(gates, 'map-B', 13_000, storage).state.best, 1800);
  const movedGate = gates.map(({position, jump}) => ({position: [position[0] + 1, ...position.slice(1)], jump}));
  assert.notEqual(obstacleRecordKey('map-A', movedGate), key);
  assert.notEqual(obstacleRecordKey('map-A', gates, start),
    obstacleRecordKey('map-A', gates, [start[0] + .3, ...start.slice(1)]));
});

test('flight/ragdoll/cover can invalidate a run; timed-out and cancelled attempts never save', () => {
  let writes = 0;
  const storage = () => ({setItem: () => writes++});
  const invalid = createObstacleTrial(gates, 'map', 2_000, storage);
  invalid.update(2_100, gates[0].position, {...floor, valid: false});
  assert.equal(invalid.state.phase, 'cancelled');
  const expired = createObstacleTrial(gates, 'map', 2_000, storage);
  expired.update(93_000, gates[0].position, floor);
  assert.equal(expired.state.phase, 'cancelled');
  assert.equal(writes, 0);
});

test('blocked localStorage permits a complete session-only attempt', () => {
  const run = createObstacleTrial(gates, 'map', 2_000, () => { throw Error('disabled'); });
  complete(run, 2_000);
  assert.equal(run.state.best, 1800);
});

test('shipped atrium supports all three gates using the same GLB ray probes as the game', async () => {
  const {readFile} = await import('node:fs/promises');
  const {Vector3} = await import('three');
  const {loadMapCollision} = await import('../tools/check_map_geometry.js');
  const {createObstacleProbe} = await import('../obstacle-course.js');
  const map = JSON.parse(await readFile(new URL('../dist/school-map.json', import.meta.url)));
  const {hit} = await loadMapCollision(await readFile(new URL('../dist/' + map.geometry.url, import.meta.url)));
  const spawn = map.spawns.find(item => item.id === map.defaultSpawnId);
  const down = new Vector3(0, -1, 0);
  const start = hit(new Vector3().fromArray(spawn.position), down, 2.5).point.toArray();
  const [dx,,dz] = spawn.direction;
  const probe = createObstacleProbe(hit, {bodyRadius:.3, standingEye:1.62});
  const initialYaw = Math.atan2(-dx, -dz);
  const route = findObstacleCourse(start, initialYaw, probe.floor, probe.pathClear);
  assert.equal(route?.length, 3);
  assert.ok(route.every(gate => Math.abs(gate.position[1] - start[1]) <= .12));
  // The real starting path may be around a corner. Its heading hint must point
  // to the accepted position, not the blocked view the map starts with.
  const [firstX, , firstZ] = route[0].position;
  const origin = {x: start[0], z: start[2]};
  const aim = Math.atan2(start[0] - firstX, start[2] - firstZ);
  assert.equal(chaosBearing(origin, initialYaw, firstX, firstZ).arrow, '→');
  assert.equal(chaosBearing(origin, aim, firstX, firstZ).arrow, '↑');
  assert.ok(route.every((gate, index) => probe.pathClear(index ? route[index - 1].position : start, gate.position, gate.jump)));
});
