import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Mesh, MeshBasicMaterial, PlaneGeometry, Raycaster, Vector3} from 'three';
import {createNearestHit} from '../nearest-hit.js';
import {acousticProbeInterval, createAcousticZoneTracker, schoolAcousticZone} from '../audio-zones.js';

test('classifies room, stairs, sports hall, atrium, corridor and exterior with at most six probes', () => {
  const position = new Vector3(1, 2, 3);
  function fixture(floor, roof, sides) {
    const contact = x => x && {distance: x[1], object: {material: {name: x[0]}}};
    const calls = [];
    const result = schoolAcousticZone(position, 1.62, (origin, dir, distance) => {
      assert.equal(origin, position);
      calls.push(distance);
      if (dir.y < 0) return contact(floor);
      if (dir.y > 0) return contact(roof);
      const i = dir.x > 0 ? 0 : dir.x < 0 ? 1 : dir.z > 0 ? 2 : 3;
      return contact(sides?.[i]);
    });
    return [result, calls.length];
  }
  const wall = ['wall_int', 2.45], stair = ['wall_stair', 1.3], roof = ['ceiling_diag', 1.6],
    floor = ['floor_f2', 1.63];
  assert.deepEqual(fixture(['room_lab', 1.62]), ['room', 1]);
  assert.deepEqual(fixture(['stair_strip', 1.62]), ['stairs', 1]);
  assert.deepEqual(fixture(['V15 • синяя разметка', 1.62]), ['gym', 1]);
  assert.deepEqual(fixture(['courtyard', 1.62]), ['open', 1]);
  assert.deepEqual(fixture(null), ['open', 1]);
  assert.deepEqual(fixture(floor, roof, [wall, null, wall, wall]), ['corridor', 6]);
  assert.deepEqual(fixture(floor, roof, [wall, stair, null, stair]), ['stairs', 6]);
  assert.deepEqual(fixture(floor, ['plenum', 1.85], [null, null, null, ['wall_int', 7]]), ['atrium', 6]);
  assert.deepEqual(fixture(floor, ['plenum', 5.6]), ['atrium', 6]);
  assert.deepEqual(fixture(floor, null), ['open', 6]);
  assert.equal(acousticProbeInterval, 500);
});

test('zone tracker ignores a single door-edge or stair-edge sample', () => {
  const zoning = createAcousticZoneTracker();
  assert.equal(zoning.update('room'), 'room');
  assert.equal(zoning.update('corridor'), 'room');
  assert.equal(zoning.update('room'), 'room');
  assert.equal(zoning.update('corridor'), 'room');
  assert.equal(zoning.update('corridor'), 'corridor');
  zoning.clear();
  assert.equal(zoning.update('gym'), 'gym');
});

test('white paint needs immediate court support and never changes the collision hit or ray budget', () => {
  // Stay off the plane's diagonal shared edge.
  const origin = new Vector3(.2, 1.62, 0);
  const plane = new PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  function floor(name, depth = 0) {
    const mesh = new Mesh(plane, new MeshBasicMaterial({name}));
    mesh.position.y = -depth;
    mesh.updateMatrixWorld();
    return mesh;
  }
  const marking = floor('court_white');
  const court = 'V15 • спортивное покрытие';
  const line = 'V15 • синяя разметка';
  const cover = floor('краска 107 · 22 · 1-0-3');
  for (const [under, expected, first = marking] of [
    [[floor(court, .009)], 'gym'],
    [[floor(line, .00055)], 'gym'],
    [[], 'open'],
    [[floor(court, .011)], 'open'],
    [[floor('V15 • графит', .004)], 'open'],
    [[floor('room_floor', .003), floor(court, .009)], 'open'],
    // The painted cover over the gym of v107, and the same paint elsewhere.
    [[floor(court, .02)], 'gym', cover],
    [[floor(court, .05)], 'open', cover],
    [[floor('room_floor', .01)], 'open', cover],
  ]) {
    const ray = new Raycaster();
    ray.firstHitOnly = true;
    const hit = createNearestHit(ray, [first, ...under]);
    let count = 0;
    const zone = schoolAcousticZone(origin, 1.62, (...args) => { count++; return hit(...args); });
    assert.equal(zone, expected);
    assert.equal(count, expected === 'gym' ? 1 : 6);
    assert.equal(hit(origin, new Vector3(0, -1, 0), 2).object, first);
  }
});
