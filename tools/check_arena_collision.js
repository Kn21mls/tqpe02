import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {Vector3} from 'three';
import {readArenaCollision} from '../arena-collision.js';
import {artifactDirectory, prepareSourceArena} from './export_arena_collision.js';

const pin = JSON.parse(await readFile(new URL('pin.json', artifactDirectory)));
const bytes = gunzipSync(await readFile(new URL('arena.bin.gz', artifactDirectory)));
assert.equal(bytes.length, pin.bytes);
assert.equal(createHash('sha256').update(bytes).digest('hex'), pin.sha256);
const source = await prepareSourceArena();
assert.equal(pin.version, source.map.version);
assert.equal(pin.geometrySha256, source.map.geometry.sha256);
const cached = readArenaCollision(Uint8Array.from(bytes).buffer, pin.version);
assert.deepEqual(cached.interactions, source.interactions);
assert.deepEqual(cached.arena.nodes.map(node => node.position.toArray()), source.arena.nodes.map(node => node.position.toArray()));
assert.deepEqual(cached.arena.taskNodes.map(node => node.position.toArray()), source.arena.taskNodes.map(node => node.position.toArray()));
assert.deepEqual(cached.arena.hunterStart.position.toArray(), source.arena.hunterStart.position.toArray());
assert.throws(() => readArenaCollision(Uint8Array.from(bytes).buffer, '0'.repeat(64)), /versions differ/);

const cachedIndices = new Map(cached.arena.nodes.map((node, index) => [node, index]));
const sourceIndices = new Map(source.arena.nodes.map((node, index) => [node, index]));
assert.deepEqual(cached.arena.nodes.map(node => node.links.map(link => cachedIndices.get(link))),
  source.arena.nodes.map(node => node.links.map(link => sourceIndices.get(link))));

const lower = source.arena.nodes.reduce((lowest, node) => node.position.y < lowest.position.y ? node : lowest);
if (source.map.spawns.some(spawn => spawn.id === 'ground-floor')) {
  assert.ok(source.arena.first.position.y - lower.position.y > 2, 'The current map needs a connected ground-storey route');
  const route = source.arena.route(source.arena.first, lower);
  assert.ok(route.some(node => node.position.y > lower.position.y + .5 && node.position.y < source.arena.first.position.y - .5));
  assert.ok(source.arena.route(lower, source.arena.first).length > 0);
}
let rays = 0;
function compare(origin, direction, length) {
  const expected = source.hit(origin, direction, length);
  const actual = cached.hit(origin, direction, length);
  assert.equal(Boolean(actual), Boolean(expected), 'Ray hit mismatch from ' + origin.toArray());
  if (expected) assert.ok(Math.abs(actual.distance - expected.distance) < .001, 'Ray distance mismatch');
  rays++;
}

for (const node of source.arena.nodes) {
  const ground = node.position.clone().add(new Vector3(0, .3, 0));
  compare(ground, new Vector3(0, -1, 0), 1.3);
  assert.equal(cached.arena.contains(node.position.x, node.position.z, node.position.y), true);
  for (const heading of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    compare(node.position.clone().add(new Vector3(0, 1.1, 0)), new Vector3(heading[0], 0, heading[1]), 2.5);
  }
}
console.log('Arena spawn, nodes, match checkpoints and ' + rays + ' collision rays match the visual map (within 1 mm).');
