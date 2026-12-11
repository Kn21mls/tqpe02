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
const packed = Uint8Array.from(bytes).buffer;
const cached = readArenaCollision(packed, pin.version);
assert.deepEqual(cached.interactions, source.interactions);
assert.deepEqual(cached.arena.nodes.map(node => node.position.toArray()), source.arena.nodes.map(node => node.position.toArray()));
assert.deepEqual(cached.arena.taskNodes.map(node => node.position.toArray()), source.arena.taskNodes.map(node => node.position.toArray()));
assert.deepEqual(cached.arena.hunterStart.position.toArray(), source.arena.hunterStart.position.toArray());
assert.throws(() => readArenaCollision(packed, '0'.repeat(64)), /versions differ/);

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

// The two red sofas share an authored mesh. Ignoring one may only remove
// its exact claimed faces; the other sofa and a real locker must stay solid.
const oldFixture = 'd61c2ff1fe8ce791fad3e165a74e39bf0a0a3c1cb1df8f81c4e3c0f63e8d0e66';
const [,,jsonBytes,positions,indices,treeBytes] = new Uint32Array(packed, 0, 6);
const ownershipAt = 24 + jsonBytes + 4 * (positions + indices) + treeBytes;
if (source.map.geometry.sha256 === oldFixture && new Uint32Array(packed, 4, 1)[0] === 2) {
  const owner = 'leather_red#s0jka1';
  const centre = new Vector3(65.3046875,4,28.5380859375);
  const right = new Vector3(1,0,0), left = new Vector3(-1,0,0);
  const nextSofa = source.hit(centre,right,7,owner);
  const locker = source.hit(centre,left,7,owner);
  assert.equal(nextSofa?.object?.name,'mesh_11_89');
  assert.equal(locker?.object?.material?.name,'locker_steel');
  assert.ok(Math.abs(cached.hit(centre,right,7,owner).distance-nextSofa.distance) < .001);
  assert.ok(Math.abs(cached.hit(centre,left,7,owner).distance-locker.distance) < .001);
  for (const direction of [right,left,new Vector3(0,0,1),new Vector3(0,0,-1)]) {
    for (const distance of [.07,.14,.21,.28,.35]) {
      assert.ok(cached.hit(centre,direction,distance));
      assert.ok(cached.hit(centre,direction,distance,'leather_red#wrong'));
      assert.equal(cached.hit(centre,direction,distance,owner),null);
    }
  }
  const firstOwnership = new Uint32Array(packed, ownershipAt, 3);
  const originalCode = firstOwnership[2];
  firstOwnership[2] = 0xffffffff;
  assert.throws(() => readArenaCollision(packed,pin.version), /ownership runs/);
  firstOwnership[2] = originalCode;
  const legacyBytes = packed.slice(0,ownershipAt);
  new Uint32Array(legacyBytes,4,1)[0] = 1;
  const legacy = readArenaCollision(legacyBytes,pin.version);
  assert.ok(Math.abs(legacy.hit(centre,right,7,owner).distance-cached.hit(centre,right,7).distance) < .001);
  console.log('20/20 packed filtered rays clear only own sofa; same-mesh sofa and real locker remain solid. Format 1 reads and fails closed.');
}
