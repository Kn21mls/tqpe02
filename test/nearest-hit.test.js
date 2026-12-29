import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, DoubleSide, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Raycaster, Vector3} from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {acceleratedRaycast, computeBoundsTree} from 'three-mesh-bvh';
import {createNearestHit} from '../nearest-hit.js';

const material = new MeshBasicMaterial({side: DoubleSide});
const origin = new Vector3(), right = new Vector3(1, 0, 0);
function meshAt(x, y = 0, geometry = new BoxGeometry(1, 1, 1)) {
  geometry.boundsTree ??= computeBoundsTree.call(geometry);
  const mesh = new Mesh(geometry, material);
  mesh.raycast = acceleratedRaycast;
  mesh.position.set(x, y, 0);
  mesh.updateMatrixWorld(true);
  return mesh;
}

function compare(meshes) {
  const a = new Raycaster(), b = new Raycaster();
  a.firstHitOnly = b.firstHitOnly = true;
  const fast = createNearestHit(b, meshes);
  return (from = origin, along = right, far = 20, layer = 0) => {
    a.layers.set(layer);
    b.layers.set(layer);
    a.set(from, along);
    a.far = far;
    const actual = fast(from, along, far);
    assert.deepEqual(actual, a.intersectObjects(meshes, false)[0]);
    return actual;
  };
}

test('the world broad phase preserves misses, nearest distance and stable equal-hit order', () => {
  const far = meshAt(12), fartherOffAxis = meshAt(7, 1.2), first = meshAt(5), tie = meshAt(5);
  const ray = compare([far, fartherOffAxis, first, tie]);
  assert.equal(ray(origin, right, 4), undefined);
  assert.equal(ray().object, first);
  assert.equal(ray(origin, right, 4.5).object, first);
  first.layers.set(1);
  assert.equal(ray().object, tie);
  assert.equal(ray(origin, right, 20, 1).object, first);
});

test('retains hits inside the enclosing box and after transforms or geometry replacement', () => {
  const mixed = mergeGeometries([
    new BoxGeometry(1, 1, 1).translate(-2, 0, 0),
    new BoxGeometry(1, 1, 1).translate(.7, 0, 0),
    new BoxGeometry(1, 1, 1).translate(3, 0, 0),
  ]);
  const local = meshAt(0, 0, mixed), door = meshAt(5, 6);
  const dynamic = [local, door];
  const ray = compare(dynamic);
  assert.equal(ray(origin, right, .35).object, local);
  const saved = ray();
  door.position.set(1.5, 0, 0);
  door.scale.set(.5, 2, 1);
  door.rotateZ(.1);
  door.updateMatrixWorld(true);
  assert.equal(ray(new Vector3(.8, 0, 0), right).object, local);
  dynamic.shift();
  assert.equal(ray().object, door);
  assert.equal(saved.object, local);
  const replacement = new BoxGeometry(1, 1, 1).translate(0, 9, 0);
  computeBoundsTree.call(replacement);
  door.geometry = replacement;
  assert.equal(ray(), undefined);
  replacement.translate(0, -9, 0);
  replacement.boundsTree.refit();
  assert.equal(ray().object, door);
});

test('instanced and custom raycasts use the original Three path', () => {
  const ordinary = meshAt(9);
  const custom = meshAt(3, 15);
  custom.raycast = (raycaster, hits) => {
    if (raycaster.far >= 3) hits.push({distance: 3, point: new Vector3(3, 0, 0), object: custom});
  };
  const instances = new InstancedMesh(new BoxGeometry(1, 1, 1), material, 2);
  instances.setMatrixAt(0, new Matrix4().makeTranslation(6, 0, 0));
  instances.setMatrixAt(1, new Matrix4().makeTranslation(4, 0, 0));
  instances.updateMatrixWorld(true);
  const ray = compare([instances, ordinary, custom]);
  assert.equal(ray().object, custom);
  custom.layers.disable(0);
  assert.equal(ray().instanceId, 1);
});

test('one still step gives the same answers as separate rays, instanced groups included', () => {
  let seed = 7;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const meshes = Array.from({length: 60}, () => {
    const mesh = meshAt(random() * 16 - 8, random() * 6 - 3);
    mesh.position.z = random() * 16 - 8;
    mesh.rotation.set(random() * 6, random() * 6, 0);
    mesh.updateMatrixWorld(true);
    return mesh;
  });
  const group = new InstancedMesh(meshes[0].geometry, material, 5), place = new Matrix4();
  for (let i = 0; i < 5; i++) group.setMatrixAt(i, place.makeTranslation(random() * 16 - 8, 0, random() * 16 - 8));
  group.position.y = .5;
  group.updateMatrixWorld(true);
  meshes.splice(20, 0, group);
  meshes[5].layers.set(2);
  const plain = new Raycaster(), quick = new Raycaster();
  plain.firstHitOnly = quick.firstHitOnly = true;
  const nearest = createNearestHit(quick, meshes);
  let hits = 0;
  const probe = () => {
    const from = new Vector3(random() * 16 - 8, random() * 4 - 2, random() * 16 - 8);
    const along = new Vector3(random() - .5, random() < .3 ? 0 : random() - .5, random() - .5).normalize(), far = random() * 6;
    plain.set(from, along);
    plain.far = far;
    const expected = plain.intersectObjects(meshes, false)[0];
    assert.deepEqual(nearest(from, along, far), expected);
    if (expected) hits++;
  };
  nearest.whileStill(() => { for (let i = 0; i < 300; i++) probe(); });
  assert.ok(hits > 40);
  // Whatever moved between two steps is seen again by the next one.
  group.setMatrixAt(0, place.makeTranslation(1, 0, 1));
  group.instanceMatrix.needsUpdate = true;
  group.boundingSphere = null;
  meshes[9].position.set(0, 0, 0);
  meshes[9].updateMatrixWorld(true);
  nearest.whileStill(() => { for (let i = 0; i < 300; i++) probe(); });
  meshes.pop();
  for (let i = 0; i < 100; i++) probe();
});
