import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {Vector3, Raycaster, Group, PerspectiveCamera} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {createStudentBody} from '../student-body.js';
import {withFirstPersonRecoveryAnchor} from '../first-person-student.js';
import {createStudentActor, studentModelURL} from '../student-model.js';

const weights = {crouch: 0, air: 0, carry: 0, reach: 0};
const meshes = root => {
  const result = [];
  root.traverse(mesh => { if (mesh.isSkinnedMesh) result.push(mesh); });
  return result;
};
async function asset(name = studentModelURL.split("/").pop()) {
  const url = new URL('../dist/characters/' + name, import.meta.url);
  const bytes = await readFile(url);
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
}

test('local body masks only the head and neck; full remote glTF and hands are unchanged', async () => {
  const model = await asset("student-v2.glb");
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
      ['reach', 0, {...weights, reach: 1}], ['getup', 0, weights],
    ]) {
      body.reset();
      if (label === 'getup') body.recoverFromFall();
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

test('rasterizing a recovery keeps the eye clear without moving the authoritative floor anchor', async () => {
  const body = createStudentBody(await asset());
  const rendered = meshes(body.root).filter(mesh => mesh.visible);
  const footAnchor = new Vector3(4, 0, 9);
  body.root.position.copy(footAnchor);
  body.update(1 / 60, 0, 0, false, 0, weights);
  const ray = new Raycaster();
  ray.near = .045;
  ray.far = .16;
  const dir = new Vector3();
  const offset = new Vector3();
  try {
    for (const [x, z] of [[.48, .52], [-.66, .42], [0, -.69], [0, 0]]) {
      for (const residual of [1, .75, .5, .25, 0]) {
        offset.set(x, -1.39, z).multiplyScalar(residual);
        const eye = footAnchor.clone().add(offset).add(new Vector3(0, 1.62, 0));
        withFirstPersonRecoveryAnchor(body.root, offset, () => {
          assert.equal(body.root.position.x, eye.x);
          assert.equal(body.root.position.z, eye.z);
          assert.equal(body.root.position.y, footAnchor.y, 'feet must not sink during camera easing');
          body.root.updateMatrixWorld(true);
          for (const mesh of rendered) mesh.computeBoundingSphere();
          for (const pitch of [0, -.24, -.78]) {
            for (const x of [-.10, 0, .10]) {
              ray.set(eye, dir.set(x, Math.sin(pitch), -Math.cos(pitch)).normalize());
              assert.equal(ray.intersectObjects(rendered).length, 0, 'visible clothing must not cut the view during rise');
            }
          }
        });
        assert.deepEqual(body.root.position.toArray(), footAnchor.toArray());
      }
    }
    assert.throws(() => withFirstPersonRecoveryAnchor(body.root, new Vector3(1, -2, 1), () => { throw new Error('renderer'); }), /renderer/);
    assert.deepEqual(body.root.position.toArray(), footAnchor.toArray());
  } finally { body.dispose(); }
});

test('local trouser and shoe finishes follow the bind pose, not remote materials', async () => {
  const gltf = await asset();
  const body = createStudentBody(gltf);
  const remote = createStudentActor(gltf);
  try {
    const camera = new PerspectiveCamera(72,16/9,.1,350);
    camera.position.y=1.62;
    camera.rotation.x=-1.27;
    camera.updateMatrixWorld(true);
    body.update(1/60,0,0,false,0,weights);
    body.root.updateMatrixWorld(true);
    for (const name of ['trousers','shoes']) {
      const mesh = meshes(body.root).find(m => m.material.name===name);
      const other = meshes(remote.root).find(m => m.material.name===name);
      assert.notEqual(mesh.material, other.material);
      assert.doesNotMatch(other.material.customProgramCacheKey(),/first-person/);
      const shader = {uniforms:{},vertexShader:'#include <begin_vertex>',fragmentShader:'#include <color_fragment>'};
      mesh.material.onBeforeCompile(shader);
      assert.ok(shader.uniforms.legBind.value.isMatrix4);
      assert.match(shader.fragmentShader,name==='shoes' ? /laces/ : /crease/);
      const point = new Vector3();
      let top = -Infinity;
      for(let i=0; i<mesh.geometry.attributes.position.count; i++) {
        mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld).project(camera);
        if(Math.abs(point.x)<1 && Math.abs(point.z)<1) top=Math.max(top,point.y);
      }
      assert.ok(top > (name==='shoes' ? -.48 : -.62), name+' must be in view when looking down');
    }
  } finally {body.dispose(); remote.dispose();}
});

test('both routes ship identical v3, with only the head group hidden on the local rig', async () => {
  const file = dir => readFile(new URL('../dist/' + dir + studentModelURL, import.meta.url));
  assert.deepEqual(await file(''), await file('room-305/'));
  const model = await asset();
  const body = createStudentBody(model);
  const remote = createStudentActor(model);
  try {
    const full = new Map(meshes(remote.root).map(m => [m.material.name, m]));
    assert.equal(full.size, 10);
    let triangles = 0;
    for (const part of meshes(body.root)) {
      const name = part.material.name;
      const other = full.get(name);
      assert.equal(other.visible, true);
      assert.equal(part.geometry, other.geometry);
      assert.notEqual(part.material, other.material);
      assert.equal(part.visible, !['face', 'hair', 'features'].includes(name), name);
      triangles += part.geometry.index.count / 3;
      assert.ok(part.geometry.attributes.color);
    }
    assert.ok(triangles < 8500);
  } finally { body.dispose(); remote.dispose(); }
});

test('all v2 keyframes survive packing by joint name, including left/right limb tracks', async () => {
  const base = await asset('student-v2.glb');
  const current = await asset();
  assert.equal(current.animations.length, base.animations.length);
  for (const clip of base.animations) {
    const next = current.animations.find(c => c.name === clip.name);
    assert.equal(next.duration, clip.duration);
    assert.equal(next.tracks.length, clip.tracks.length);
    for (const track of clip.tracks) {
      const other = next.tracks.find(t => t.name === track.name);
      assert.deepEqual(other.times, track.times);
      assert.deepEqual(other.values, track.values);
    }
  }
});
