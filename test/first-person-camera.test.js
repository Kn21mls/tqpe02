import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {Vector3, Raycaster, Group} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {createStudentBody} from '../student-body.js';
import {createStudentActor} from '../student-model.js';

const weights = {crouch: 0, air: 0, carry: 0, reach: 0};
const meshes = root => {
  const result = [];
  root.traverse(mesh => { if (mesh.isSkinnedMesh) result.push(mesh); });
  return result;
};
async function asset() {
  const url = new URL('../dist/characters/student-v1.glb', import.meta.url);
  const bytes = await readFile(url);
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
}

test('local body masks only the head and neck; full remote glTF and hands are unchanged', async () => {
  const model = await asset();
  const body = createStudentBody(model);
  const remote = createStudentActor(model);
  try {
    const byName = root => new Map(meshes(root).map(mesh => [mesh.material.name, mesh]));
    const local = byName(body.root), full = byName(remote.root);
    body.root.updateMatrixWorld(true);
    assert.equal(local.get('hair').visible, false);
    assert.equal(full.get('hair').visible, true);
    const hands = local.get('skin'), covering = full.get('skin');
    assert.notEqual(hands.geometry, covering.geometry, 'local index is not shared with the remote rig');
    assert.equal(covering.geometry.index.count, 1428);
    assert.ok(hands.visible && hands.geometry.index.count > 0 && hands.geometry.index.count < 1428);
    const point = new Vector3();
    const {position} = hands.geometry.attributes;
    for (const vertex of hands.geometry.index.array) {
      point.fromBufferAttribute(position, vertex).applyMatrix4(hands.matrixWorld);
      assert.ok(point.y < .86, 'every remaining skin triangle is from the authored hand region');
    }
    for (const name of ['jacket', 'shirt', 'trousers', 'shoes']) {
      assert.ok(local.get(name).visible, name);
      assert.equal(local.get(name).geometry, full.get(name).geometry, 'clothes and shoes are not masked');
    }
  } finally { body.dispose(); remote.dispose(); }
});

test('unrecognized first-person topology fails closed so the tour keeps procedural legs', () => {
  assert.throws(() => createStudentBody({scene: new Group(), animations: []}), /Unrecognized first-person student geometry/);
});

test('the local rig stays off the lens while walking, running, lowering, crouching, jumping and carrying', async () => {
  const body = createStudentBody(await asset());
  const rendered = meshes(body.root).filter(mesh => mesh.visible);
  const ray = new Raycaster();
  const direction = new Vector3();
  const check = (label, eye, deg, x) => {
    const angle = deg * Math.PI / 180;
    ray.set(new Vector3(0, eye, 0), direction.set(x, -Math.sin(angle), -Math.cos(angle)).normalize());
    ray.near = .1;
    ray.far = .165;
    assert.equal(ray.intersectObjects(rendered).length, 0, label + ' entered the central near plane');
  };
  try {
    assert.equal(body.update(1 / 60, 0, 0, false, 0, weights), false, 'standing still does not queue frames');
    for (const [label, speed, state] of [
      ['idle', 0, weights], ['walk', 2.4, weights], ['run', 4.3, weights],
      ['crouch walk', 1.35, {...weights, crouch: 1}],
      ['jump', 0, {...weights, air: 1}], ['carry', 0, {...weights, carry: 1}],
      ['reach', 0, {...weights, reach: 1}],
    ]) {
      body.reset();
      for (let frame = 0; frame < 72; frame++) {
        const lowering = label === 'crouch walk' ? 1 - Math.exp(-14 * frame / 60) : 0;
        const crouch = label === 'crouch walk' ? {...state, crouch: 1 - Math.exp(-15 * frame / 60)} : state;
        body.update(1 / 60, speed / 60, 0, speed > 3.1, 0, crouch);
        body.root.updateMatrixWorld(true);
        for (const mesh of rendered) mesh.computeBoundingSphere();
        for (const x of [-.12, 0, .12]) for (const angle of [0, 20, 45, 60]) {
          check(label, 1.62 - .70 * lowering, angle, x);
        }
      }
    }
    body.reset();
    body.update(1 / 60, 0, 0, false, 0, weights);
    body.root.updateMatrixWorld(true);
    const shoe = rendered.find(mesh => mesh.material.name === 'shoes');
    const point = shoe.getVertexPosition(shoe.geometry.index.getX(0), new Vector3());
    shoe.localToWorld(point);
    const eye = new Vector3(0, 1.62, 0);
    ray.set(eye, point.sub(eye).normalize());
    ray.far = 2;
    assert.ok(ray.intersectObject(shoe).length, 'a downward ray can still see the actual shoe geometry');
  } finally { body.dispose(); }
});
