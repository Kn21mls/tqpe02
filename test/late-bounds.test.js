import assert from 'node:assert/strict';
import test from 'node:test';
import {BufferGeometry, DoubleSide, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Raycaster, SphereGeometry, TorusKnotGeometry, Vector3} from 'three';
import {acceleratedRaycast, computeBoundsTree, MeshBVH} from 'three-mesh-bvh';
import {finishBoundsTrees, LateBounds, postponeBoundsTrees} from '../late-bounds.js';
import {createNearestHit} from '../nearest-hit.js';
import {makeFlightMeshSweep} from '../player-clearance.js';

function school(prepare) {
  const material = new MeshBasicMaterial({side: DoubleSide}), meshes = [];
  for (let i = 0; i < 12; i++) {
    const mesh = new Mesh(i % 2 ? new TorusKnotGeometry(1, .3, 90, 12) : new SphereGeometry(1, 30, 20), material);
    mesh.position.set(i % 4 * 4, 0, Math.floor(i / 4) * 4);
    mesh.rotation.y = i;
    mesh.updateMatrixWorld(true);
    meshes.push(mesh);
  }
  const copies = new InstancedMesh(new SphereGeometry(.5, 12, 8), material, 3);
  for (let i = 0; i < 3; i++) copies.setMatrixAt(i, new Matrix4().makeTranslation(i * 4, 2, 2));
  copies.updateMatrixWorld(true);
  meshes.push(copies);
  for (const mesh of meshes) if (!mesh.isInstancedMesh) mesh.raycast = acceleratedRaycast;
  prepare(meshes);
  return meshes;
}
const early = () => school(meshes => { for (const {geometry} of meshes) computeBoundsTree.call(geometry); });
const built = meshes => meshes.filter(({geometry}) => geometry.boundsTree.built).length;

test('rays and the body find exactly the same, only the trees that were met are built', () => {
  const late = school(postponeBoundsTrees), full = early(), old = Mesh.prototype.raycast;
  Mesh.prototype.raycast = acceleratedRaycast;
  try {
    const cast = meshes => { const ray = new Raycaster(); ray.firstHitOnly = true; return createNearestHit(ray, meshes); };
    const [a, b] = [cast(late), cast(full)], from = new Vector3(), way = new Vector3();
    assert.equal(built(late), 0);
    a(from.set(0, .1, -3), way.set(0, 0, 1), 3); // One thing stands there.
    assert.ok(built(late) >= 1 && built(late) <= 2, 'built ' + built(late));
    let hits = 0;
    for (let i = 0; i < 1500; i++) {
      from.set(i * 7.3 % 16 - 2, i * 1.7 % 5 - 1, i * 3.1 % 12 - 2);
      way.set(Math.sin(i), Math.sin(i * 2.3) * .7, Math.cos(i * 1.9)).normalize();
      const [one, two] = [a(from, way, 9), b(from, way, 9)];
      assert.equal(one?.distance.toFixed(5), two?.distance.toFixed(5));
      if (one) { hits++; assert.equal(late.indexOf(one.object), full.indexOf(two.object)); assert.equal(one.instanceId, two.instanceId); }
    }
    assert.ok(hits > 100, 'hits: ' + hits);
    const [c, d] = [makeFlightMeshSweep(late, .3), makeFlightMeshSweep(full, .3)];
    for (let i = 0; i < 60; i++) {
      from.set(i * 2.7 % 14 - 1, 1.2, i * 1.3 % 10 - 1);
      assert.equal(c.isClear(from, 1.62), d.isClear(from, 1.62));
      assert.equal(c(from, 1.62, .6, 0, .3), d(from, 1.62, .6, 0, .3));
    }
  } finally { Mesh.prototype.raycast = old; }
});

test('the size is known before the tree and holds every triangle', () => {
  const geometry = new TorusKnotGeometry(1, .3, 90, 12), late = new LateBounds(geometry);
  geometry.setIndex([...geometry.index.array].slice(0, 300)); // A part of a shared list of points.
  const box = late.getBoundingBox({copy(value) { return value.clone(); }});
  assert.equal(late.built, undefined);
  const real = new MeshBVH(geometry).getBoundingBox(box.clone());
  assert.ok(box.clone().expandByScalar(1e-4).containsBox(real) && real.clone().expandByScalar(1e-4).containsBox(box));
});

test('the background builds what is left, takes turns and stops with the round', async () => {
  const meshes = school(postponeBoundsTrees);
  let turns = 0;
  await finishBoundsTrees(meshes, () => { turns++; }, () => turns < 5);
  assert.equal(built(meshes), 4);
  await finishBoundsTrees(meshes, () => { turns++; });
  assert.equal(built(meshes), meshes.length);
  assert.equal(turns, 5 + meshes.length - 4);
  const ready = new BufferGeometry();
  ready.boundsTree = {ready: true};
  postponeBoundsTrees([{geometry: ready}]);
  assert.deepEqual(ready.boundsTree, {ready: true}, 'a finished tree stays');
  const loose = new SphereGeometry(1, 8, 6).toNonIndexed();
  postponeBoundsTrees([{geometry: loose}]);
  assert.ok(loose.boundsTree instanceof MeshBVH && loose.index, 'a list of corners appears as before');
});
