import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {Vector3} from 'three';
import {readArenaCollision} from '../arena-collision.js';
import {packArena} from '../hunt-arena.js';
import {createVisibility, panelReach} from '../room-arena.js';
import {artifactDirectory, clientArenaFile, prepareSourceArena} from './export_arena_collision.js';

const pin = JSON.parse(await readFile(new URL('pin.json', artifactDirectory)));
const bytes = gunzipSync(await readFile(new URL('arena.bin.gz', artifactDirectory)));
assert.equal(bytes.length, pin.bytes);
assert.equal(createHash('sha256').update(bytes).digest('hex'), pin.sha256);
const source = await prepareSourceArena();
assert.equal(pin.version, source.map.version);
assert.equal(pin.geometrySha256, source.map.geometry.sha256);

// The room server and the browser read the same arena the walk produces today.
const packed = {version: source.map.version, ...packArena(source.arena)};
assert.deepEqual(JSON.parse(await readFile(clientArenaFile)), packed, 'dist/school-arena.json is stale: run npm run build:arena');
const cached = readArenaCollision(Uint8Array.from(bytes).buffer, pin.version);
assert.equal(cached.arena.nodes.length, source.arena.nodes.length);
cached.arena.nodes.forEach((node, i) => assert.ok(node.position.distanceTo(source.arena.nodes[i].position) < .001));
assert.equal(cached.arena.sites.length, source.arena.sites.length);
assert.throws(() => readArenaCollision(Uint8Array.from(bytes).buffer, '0'.repeat(64)), /versions differ/);

function linkIndices(nodes) {
  const indices = new Map(nodes.map((node, index) => [node, index]));
  return nodes.map(node => node.links.map(link => indices.get(link)).sort((a, b) => a - b));
}
assert.deepEqual(linkIndices(cached.arena.nodes), linkIndices(source.arena.nodes));
const lower = cached.arena.first;
const upper = cached.arena.hunterStart;
assert.ok(upper.position.y - lower.position.y > 2, 'The arena needs a connected upper floor');
assert.ok(cached.arena.route(lower, upper).some(node =>
  node.position.y > lower.position.y + .5 && node.position.y < upper.position.y - .5
));
assert.ok(cached.arena.route(upper, lower).length > 0);

// Everything the server checks must work from every cell: a floor under the pose that the arena
// contains, each panel within reach and sight of some cell, and every wall piece blocking sight.
const down = new Vector3(0, -1, 0), probe = new Vector3(), across = new Vector3();
// The server drops fine detail, so a few cells on furniture tops (a sofa back, an armrest) only find
// the floor below; a player standing there is put back. Keep that to a handful.
const unsupported = cached.arena.nodes.filter(node => {
  const floor = cached.hit(probe.copy(node.position).setY(node.position.y + .3), down, 1.3);
  return !floor || !cached.arena.contains(node.position.x, node.position.z, floor.point.y);
});
assert.ok(unsupported.length <= cached.arena.nodes.length / 1000, 'Cells without a server floor: ' +
  unsupported.slice(0, 8).map(node => node.position.toArray().map(value => value.toFixed(2))).join(' '));
const floors = cached.arena.nodes.length - unsupported.length;
const visible = createVisibility(cached.hit);
for (const [index, site] of cached.arena.sites.entries()) {
  const usable = cached.arena.nodes.some(node => {
    const eye = node.position.clone().setY(node.position.y + 1.18);
    return eye.distanceToSquared(site.position) < (panelReach - .15) ** 2 && visible(eye, site.position);
  });
  assert.ok(usable, 'Panel site ' + index + ' cannot be reached on the server');
}
for (const wall of cached.arena.walls) {
  across.set(Math.sin(wall.yaw), 0, Math.cos(wall.yaw));
  const from = new Vector3(wall.x, wall.y + 1.1, wall.z).addScaledVector(across, -.4);
  assert.ok(cached.hit(from, across, .8), 'Wall piece does not block at ' + [wall.x, wall.z]);
}
console.log('Arena data matches the walk:', floors, 'cells with a server floor,', cached.arena.sites.length,
  'reachable panel sites,', cached.arena.walls.length, 'solid wall pieces.');
