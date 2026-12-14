import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {Matrix4, Raycaster, Vector3} from 'three';
import {acceleratedRaycast, computeBoundsTree} from 'three-mesh-bvh';
import {repairRC07Fixtures} from '../rc07-fixtures.js';
import {loadMapScene} from '../tools/check_map_geometry.js';

// Exercise the packed, released geometry, including normal seams and instancing.
const source = Buffer.concat([0, 1].map(i =>
  readFileSync(new URL('../preview-assets/room-305/school.glb.part' + i, import.meta.url))));
const scene = await loadMapScene(source);
const original = new Map();
scene.traverse(mesh => {
  if (mesh.isMesh && !mesh.isInstancedMesh) original.set(mesh, mesh.geometry.attributes.position.clone());
});
repairRC07Fixtures(scene);
repairRC07Fixtures(scene); // Re-entering the adapter must not double-shift a display.
scene.updateMatrixWorld(true);

test('RC07 displays and radiator repairs preserve every triangle in the packed batches', () => {
  const moved = {};
  let rear = Infinity;
  for (const [mesh, before] of original) {
    const {index, attributes: {position}} = mesh.geometry;
    if (position.version === 0) continue;
    const name = mesh.material.name;
    const offsets = new Float64Array(position.count);
    for (let i = 0; i < position.count; i++) {
      const dx = position.getX(i) - before.getX(i);
      const dz = position.getZ(i) - before.getZ(i);
      assert.equal(position.getY(i), before.getY(i));
      if (!dx && !dz) continue;
      moved[name] = (moved[name] || 0) + 1;
      offsets[i] = dx;
      if (['panel', 'yellow', 'wheat', 'brown'].includes(name)) {
        assert.equal(dx, -.28515625);
        assert.equal(dz, -dx);
        rear = Math.min(rear, position.getX(i) - position.getZ(i));
      } else if (name === 'radiator_white') {
        assert.ok(Math.abs(dx - .55) < 1e-5 || Math.abs(dx - .25) < 1e-5);
        assert.ok(Math.abs(dx - dz) < 1e-5);
      } else if (name === 'curtain_cream') {
        assert.ok(Math.abs(dx - .04) < 1e-5 && Math.abs(dz + .04) < 1e-5);
      } else {
        assert.equal(Math.abs(dx), 1.125);
        assert.equal(dx, dz);
      }
    }
    for (let i = 0; i < index.count; i += 3) {
      for (const j of [1, 2]) assert.ok(
        Math.abs(offsets[index.getX(i)] - offsets[index.getX(i + j)]) < 1e-5,
        name + ': partially moved triangle ' + i / 3);
    }
  }
  assert.equal(rear, -5.4453125, 'Room 305 plaster face');
  assert.deepEqual(moved, {
    panel: 24, brown: 524, wheat: 448, yellow: 272,
    radiator_white: 56, curtain_cream: 128, plastic_white: 72, aluminium: 72,
    'f3 • f3_graphs_trig': 4, 'f3 • f3_graphs_exp': 4, 'f3 • f3_graphs_hyp': 4,
    'f3 • f3_sign_graphs_ru': 4, 'f3 • f3_sign_graphs_kz': 4, 'f3 • f3_sign_graphs_en': 4
  });
});

test('RC07 frames and radiators leave all three door openings clear', () => {
  const obstacles = [...original.keys()].filter(m => m.geometry.attributes.position.version);
  const normal = new Vector3(1, 0, -1).normalize();
  for (const [x, y, z] of [[22.94, 8.7, 32.48], [24.87, 8.7, 34.41], [70.26, 4, 23.16]]) {
    for (const shift of [-.22, 0, .22]) {
      const point = new Vector3(x + shift, y, z + shift);
      const ray = new Raycaster(point.addScaledVector(normal, -.35), normal, 0, .7);
      assert.equal(ray.intersectObjects(obstacles, false).length, 0);
    }
  }
});

test('RC07 auditorium bases touch the stepped floor and actual seat cushions', () => {
  const bases = [], seats = [];
  const matrix = new Matrix4();
  scene.traverse(mesh => {
    if (!mesh.isInstancedMesh || !['steel_black', 'V74 • Синяя ткань кресел'].includes(mesh.material.name)) return;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      const bounds = mesh.geometry.boundingBox.clone().applyMatrix4(matrix);
      const height = bounds.max.y - bounds.min.y;
      if (mesh.material.name === 'steel_black' && Math.abs(height - .376) < .001) bases.push(bounds);
      if (mesh.material.name === 'V74 • Синяя ткань кресел' && height < .12) seats.push(bounds);
    }
  });
  assert.equal(bases.length, 153);
  assert.equal(seats.length, 153);
  for (const base of bases) {
    const {x} = base.getCenter(new Vector3());
    const tread = Math.round((x - 123.95) / 1.5) * .36;
    assert.ok(base.min.y <= tread && base.min.y > tread - .008);
    assert.equal(seats.filter(seat => base.intersectsBox(seat)).length, 1);
  }
});

test('RC07 board braces bridge both steel uprights at each end of the 32 panels', () => {
  const braces = scene.getObjectByName('rc07_board_braces');
  assert.equal(braces.count, 64);
  const posts = [...original.keys()].filter(m => m.material.name === 'steel_black.001');
  for (const post of posts) {
    post.geometry.boundsTree ??= computeBoundsTree.call(post.geometry);
    post.raycast = acceleratedRaycast;
  }
  const matrix = new Matrix4();
  for (let i = 0; i < braces.count; i++) {
    braces.getMatrixAt(i, matrix);
    for (const side of [-1, 1]) {
      const ray = new Raycaster(new Vector3().setFromMatrixPosition(matrix),
        new Vector3(0, 0, side).transformDirection(matrix), .24, .33);
      assert.ok(ray.intersectObjects(posts, false).length, 'missing end support: ' + i + '/' + side);
    }
  }
});
