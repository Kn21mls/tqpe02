import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {AnimationMixer, Group, Raycaster, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {createStudentActor, studentModelURL} from '../student-model.js';
import {createStudentBody} from '../student-body.js';
import {createRemoteStudents} from '../remote-students.js';
import {poseCrouched} from '../room-snapshots.js';
import {crouchRate, isGroundedCrouch, withGroundedCrouch} from '../student-crouch.js';

async function model() {
  const bytes = await readFile(new URL('../dist/' + studentModelURL, import.meta.url));
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(Uint8Array.from(bytes).buffer, '');
}

function sampleShoes(root) {
  let shoes;
  root.traverse(object => { if (object.isSkinnedMesh && object.material.name === 'shoes') shoes = object; });
  assert.ok(shoes);
  const {position, skinIndex} = shoes.geometry.attributes;
  const side = ['foot.L', 'foot.R'].map(name => Array.from({length: position.count}, (_, i) => i)
    .filter(i => shoes.skeleton.bones[skinIndex.getX(i)].userData.name === name));
  assert.deepEqual(side.map(ids => ids.length), [132, 132]);
  const point = new Vector3();
  return () => {
    root.updateMatrixWorld(true);
    return side.map(ids => {
      let y = Infinity, z = 0;
      for (const i of ids) {
        shoes.getVertexPosition(i, point).applyMatrix4(shoes.matrixWorld);
        y = Math.min(y, point.y);
        z += point.z;
      }
      return {y, z: z / ids.length};
    });
  };
}

test('the production v2 rig plants its actual soles on every crouch sample, including between baked keys', async t => {
  const gltf = await model();
  const corrected = withGroundedCrouch(gltf.scene, gltf.animations);
  for (const name of ['idle', 'walk', 'run', 'jump', 'land', 'sit', 'reach', 'fall', 'getup']) {
    assert.equal(corrected.find(clip => clip.name === name), gltf.animations.find(clip => clip.name === name),
      'leave non-crouch poses/pace untouched');
  }
  for (const name of ['crouch_idle', 'crouch_walk']) {
    const floor = [];
    let plantedSlide = 0;
    let highest = 0;
    for (const source of [gltf.animations, corrected]) {
      const scene = clone(gltf.scene);
      const sample = sampleShoes(scene);
      const mixer = new AnimationMixer(scene);
      const clip = source.find(clip => clip.name === name);
      assert.equal(isGroundedCrouch(clip), source === corrected);
      mixer.clipAction(clip).play();
      let minimum = Infinity, worstContact = 0, lastZ;
      for (let i = 0; i < 240; i++) {
        const phase = i / 240;
        mixer.setTime(phase * clip.duration);
        const feet = sample();
        const min = Math.min(...feet.map(p => p.y));
        minimum = Math.min(minimum, min);
        worstContact = Math.max(worstContact, Math.abs(min));
        if (source !== corrected) continue;
        highest = Math.max(highest, ...feet.map(p => p.y));
        if (name.endsWith('idle')) assert.ok(feet.every(foot => Math.abs(foot.y) <= .001), 'both idle feet planted');
        if (name.endsWith('walk') && phase <= .61) {
          // Advance the exact same root travel that runtime derives from speed.
          const speed = 1.35, rate = crouchRate(clip.duration, speed);
          const placed = feet[0].z - phase * clip.duration * speed / rate;
          lastZ ??= placed;
          plantedSlide = Math.max(plantedSlide, Math.abs(placed - lastZ));
        }
      }
      floor.push({minimum, worstContact});
    }
    assert.ok(floor[0].minimum > .28);
    assert.ok(floor[1].worstContact < .003);
    if (name.endsWith('walk')) {
      assert.ok(highest > .098 && highest < .105, 'the swing foot clears the floor without dragging');
      assert.ok(plantedSlide < .003, 'a supported foot remains planted at the actual 1.35 m/s crouch speed');
    }
    t.diagnostic(`${name}: legacy closest sole ${(floor[0].minimum * 100).toFixed(2)} cm high; corrected max absolute contact error ${(floor[1].worstContact * 1000).toFixed(2)} mm; support slide ${(plantedSlide * 1000).toFixed(2)} mm`);
  }
});

test('real local and remote crouch anchors stay on their accepted floor and unknown hierarchy falls back', async () => {
  const gltf = await model();
  const unsupported = clone(gltf.scene);
  unsupported.getObjectByName('shinL').position.y = .5;
  assert.equal(withGroundedCrouch(unsupported, gltf.animations), gltf.animations);
  const local = createStudentBody(gltf);
  const scene = new Group();
  const remote = createRemoteStudents(scene, null, gltf);
  const floor = 4.6, t0 = performance.now();
  const self = {id: 'a1', pose: [8, floor, 2, 0]};
  const player = {id: 'b2', pose: [8, floor, 5, 1.1], body: poseCrouched};
  try {
    local.root.position.set(...self.pose.slice(0, 3));
    const readLocal = sampleShoes(local.root);
    remote.sync([self, player], self.id, t0, t0);
    const readRemote = sampleShoes(scene);
    for (let i = 1; i < 60; i++) {
      local.update(1 / 60, 0, 0, false, 1, {air: 0, crouch: 1});
      remote.update(1 / 60, t0 + i * 1000 / 60);
    }
    assert.equal(local.clip, 'crouch_idle');
    assert.equal(remote.review()[0].clip, 'crouch_idle');
    for (const measurement of [readLocal(), readRemote()])
      assert.ok(measurement.every(foot => Math.abs(foot.y - floor) < .001), 'local/masked and full remote soles agree on the floor height');
    assert.deepEqual(local.root.position.toArray(), self.pose.slice(0, 3));
    assert.deepEqual(remote.review()[0].position, player.pose.slice(0, 3));
  } finally { local.dispose(); remote.dispose(); }
});

test('switching to and from the grip arms preserves the support phase of the moving feet', async () => {
  const actor = createStudentActor(await model());
  const soles = sampleShoes(actor.root);
  try {
    const motion = {speed: 1.35, crouched: true};
    for (let i = 0; i < 33; i++) actor.update(1 / 60, motion);
    const sameFeet = expected => soles().forEach((part, i) => {
      assert.ok(Math.abs(part.y - expected[i].y) < .0001);
      assert.ok(Math.abs(part.z - expected[i].z) < .0001);
    });
    let before = soles();
    actor.update(0, {...motion, gripping: true});
    assert.equal(actor.clip, 'grip_crouch_walk');
    sameFeet(before);
    const control = createStudentActor(await model());
    try {
      for (let i = 0; i < 45; i++) control.update(1 / 60, motion);
      for (let i = 0; i < 12; i++) actor.update(1 / 60, {...motion, gripping: true});
      sameFeet(sampleShoes(control.root)());
    } finally { control.dispose(); }
    before = soles();
    actor.update(0, motion);
    assert.equal(actor.clip, 'crouch_walk');
    sameFeet(before);
  } finally { actor.dispose(); }
});

test('standing up from a corrected crouch keeps the real first-person near field clear', async () => {
  const body = createStudentBody(await model());
  const visible = [];
  body.root.traverse(object => { if (object.isSkinnedMesh && object.visible) visible.push(object); });
  const ray = new Raycaster(), origin = new Vector3(), direction = new Vector3();
  ray.near = .1; ray.far = .165;
  try {
    for (let frame = 0; frame < 60; frame++) {
      const crouch = frame <= 30 ? Math.min(1, frame / 12) : Math.max(0, 1 - (frame - 30) / 12);
      const eye = 1.62 - .70 * crouch;
      body.update(1 / 60, 1.35 / 60, 0, false, crouch, {crouch, air: 0});
      body.root.updateMatrixWorld(true);
      for (const mesh of visible) mesh.computeBoundingSphere();
      for (const x of [-.17, 0, .17]) for (const angle of [0, .6, 1.05, 1.37]) {
        ray.set(origin.set(0, eye, 0), direction.set(x, -Math.sin(angle), -Math.cos(angle)).normalize());
        assert.equal(ray.intersectObjects(visible).length, 0, `protected lens at frame ${frame}`);
      }
    }
  } finally { body.dispose(); }
});
