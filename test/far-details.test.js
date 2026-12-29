import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, InstancedMesh, Mesh, MeshBasicMaterial, PerspectiveCamera} from 'three';
import {createFarDetails} from '../far-details.js';

const material = new MeshBasicMaterial();
function part(size, distance) {
  const mesh = new Mesh(new BoxGeometry(size, size, size), material);
  mesh.position.z = -distance;
  mesh.updateMatrixWorld(true);
  return mesh;
}

test('only tiny distant parts are skipped, and they are all back after the frame', () => {
  const near = part(.05, 2), far = part(.05, 60), door = part(1, 60), group = new InstancedMesh(new BoxGeometry(.05, .05, .05), material, 2);
  const meshes = [near, far, door, group], details = createFarDetails(meshes), camera = new PerspectiveCamera(72, 2, .1, 350);
  details.begin(camera, 'medium', 650);
  assert.deepEqual(meshes.map(mesh => mesh.visible), [true, false, true, true]);
  details.end();
  assert.ok(meshes.every(mesh => mesh.visible));
  details.begin(camera, 'high', 650);
  assert.ok(far.visible, 'High draws everything');
  details.end();
  far.visible = false;
  details.begin(camera, 'low', 650);
  details.end();
  assert.equal(far.visible, false, 'a part hidden by the game stays hidden');
});

test('walking towards a part shows it once, without blinking on the border', () => {
  const knob = part(.05, 0), details = createFarDetails([knob]), camera = new PerspectiveCamera(72, 2, .1, 350);
  let changes = 0, last;
  for (let z = 40; z > 1; z -= .02) {
    camera.position.z = z + Math.sin(z * 90) * .05;
    details.begin(camera, 'low', 650);
    if (last !== undefined && knob.visible !== last) changes++;
    last = knob.visible;
    details.end();
  }
  assert.equal(last, true);
  assert.equal(changes, 1);
});
