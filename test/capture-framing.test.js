import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {Frustum, Matrix4, PerspectiveCamera, Raycaster, Triangle, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createHallMonitor} from '../hall-monitor.js';

async function rig() {
  const bytes = await readFile(new URL('../dist/characters/hall-monitor-v1.glb', import.meta.url));
  const {scene} = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const actor = createHallMonitor(scene);
  const pieces = [], bones = [];
  actor.root.traverse(node => {
    if (node.isSkinnedMesh) pieces.push(node);
    if (node.isBone) bones.push(node);
  });
  return {actor, pieces, bones};
}

// Test posed triangles: a lens can pass through the centre of a long face
// without ever coming close to a vertex, and bind-pose bounds are stale here.
function clearance(pieces, eye) {
  let min = Infinity;
  const surface = new Triangle(), closest = new Vector3(), points = [];
  for (const mesh of pieces) {
    const {attributes, index} = mesh.geometry;
    for (let i = 0; i < attributes.position.count; i++) {
      mesh.getVertexPosition(i, points[i] ??= new Vector3()).applyMatrix4(mesh.matrixWorld);
    }
    for (let i = 0; i < index.count; i += 3) {
      surface.a = points[index.getX(i)];
      surface.b = points[index.getX(i + 1)];
      surface.c = points[index.getX(i + 2)];
      surface.closestPointToPoint(eye, closest);
      min = Math.min(min, closest.distanceToSquared(eye));
    }
  }
  return Math.sqrt(min);
}

function halfWidth(actor, pieces) {
  const side = new Vector3(1, 0, 0).applyQuaternion(actor.root.quaternion);
  const point = new Vector3();
  let span = 0;
  for (const mesh of pieces) {
    for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
      mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
      span = Math.max(span, Math.abs(point.sub(actor.root.position).dot(side)));
    }
  }
  return span;
}

test('victim view keeps the actual v1 face outside the lens through the recorded corridor tag', async () => {
  const {actor, pieces, bones} = await rig();
  const eye = new Vector3(64.91133, 5.22010, 38.03750);
  const anchor = new Vector3(64.35742, 3.60010, 38.04272);
  const face = pieces.filter(m => /head/.test(m.name));
  const legs = bones.filter(b => /shin|thigh/.test(b.name));
  assert.ok(face.length && legs.length);
  try {
    actor.root.position.copy(anchor);
    actor.capture(eye, 0);
    const stance = halfWidth(actor, pieces);
    actor.capture(eye, 1);
    assert.ok(clearance(face, eye) < .03, 'recorded case reproduces the original intrusion');
    // The first shot is the last running pose, before capture() starts.
    for (let i = 0; i < 8; i++) actor.walk(.05, .18, -Math.PI / 2, true);
    for (const reach of [null, 0, .13, .3, .44, .58, .76, .9, 1]) {
      if (reach !== null) actor.capture(eye, reach);
      actor.root.updateMatrixWorld(true);
      const saved = bones.map(b => b.quaternion.toArray());
      const soles = legs.map(b => b.matrixWorld.toArray());
      const camera = eye.clone();
      actor.withCaptureFraming(eye, () => {
        assert.ok(clearance(pieces, eye) > .13, 'whole skinned body clears the near plane');
        if (reach !== null) assert.ok(halfWidth(actor, pieces) <= stance + .001, 'fits the normal arm span');
        const focus = actor.focus(new Vector3());
        const ray = new Raycaster(eye, focus.sub(eye).normalize(), .1, 1.2);
        for (const mesh of face) mesh.computeBoundingSphere();
        const front = ray.intersectObjects(face, false)[0];
        assert.ok(front && front.distance > .15, 'camera still sees the real face');
        assert.deepEqual(legs.map(b => b.matrixWorld.toArray()), soles);
        assert.deepEqual(actor.root.position, anchor);
        assert.deepEqual(eye, camera);
      });
      assert.deepEqual(bones.map(b => b.quaternion.toArray()), saved);
    }
  } finally { actor.dispose(); }
});

test('pose guard handles crouch, vault height, locker, desk and gentle reach without camera retreat', async () => {
  const {actor, pieces, bones} = await rig();
  try {
    for (const [height, distance, cover, yaw] of [
      [.92, .55, false, .4], [1.13, .55, false, 2.9], [1.13, .98, false, -2],
      [1.85, .68, false, 0], [1.19, .9, true, -1.72], [.49, 1.04, true, 2.1]
    ]) {
      const eye = new Vector3(-Math.sin(yaw) * distance, height, -Math.cos(yaw) * distance);
      const original = eye.clone();
      for (const reach of [0, .44, .8, 1]) {
        actor.capture(eye, reach, cover);
        actor.withCaptureFraming(eye, () => {
          assert.ok(clearance(pieces, eye) > (cover ? .06 : .115));
          assert.deepEqual(eye, original);
        });
      }
    }
    const eye = new Vector3(0, 1.62, -.55);
    actor.capture(eye, 1);
    const saved = bones.map(b => b.matrixWorld.toArray());
    assert.throws(() => actor.withCaptureFraming(eye, () => { throw Error('draw'); }), /draw/);
    assert.deepEqual(bones.map(b => b.matrixWorld.toArray()), saved, 'even failed renders restore the remote pose');
    for (const view of [new Vector3(0, 1.62, 0), new Vector3(0, 1.62, -2), new Vector3(.55, 1.62, 0)]) {
      actor.withCaptureFraming(view, () => assert.deepEqual(bones.map(b => b.matrixWorld.toArray()), saved));
    }
  } finally { actor.dispose(); }
});

test('victim close-up keeps teeth with stale skinned bounds and restores mixed culling flags even on throw', async () => {
  const {actor, pieces} = await rig();
  const camera = new PerspectiveCamera(72, 570 / 358, .1, 350);
  camera.position.set(64.91133, 5.22010, 38.03750);
  const teeth = pieces.find(piece => /^Teeth /.test(piece.material.name));
  assert.ok(teeth);
  try {
    actor.root.position.set(64.35742, 3.60010, 38.04272);
    actor.capture(camera.position, 1);
    teeth.computeBoundingSphere();
    const stale = teeth.boundingSphere.clone();
    for (const [i, mesh] of pieces.entries()) mesh.frustumCulled = mesh === teeth || i % 2 === 0;
    const flags = () => pieces.map(piece => piece.frustumCulled);
    const previous = flags();
    actor.withCaptureFraming(camera.position, () => {
      camera.lookAt(actor.focus(new Vector3()));
      camera.updateMatrixWorld();
      const frustum = new Frustum().setFromProjectionMatrix(
        new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      assert.equal(frustum.intersectsObject(teeth), false, 'old sphere would cull this primitive');
      assert.ok(!teeth.frustumCulled && teeth.visible);
      assert.deepEqual(teeth.boundingSphere, stale);
      teeth.computeBoundingSphere();
      assert.equal(frustum.intersectsObject(teeth), true, 'the posed teeth really are in view');
    });
    assert.deepEqual(flags(), previous);
    for (const piece of pieces) piece.frustumCulled = !piece.frustumCulled;
    const reversed = flags();
    assert.throws(() => actor.withCaptureFraming(camera.position, () => {
      assert.ok(pieces.every(piece => !piece.frustumCulled));
      throw Error('draw interrupted');
    }), /draw interrupted/);
    assert.deepEqual(flags(), reversed);
  } finally { actor.dispose(); }
});
