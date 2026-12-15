import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {Group, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {chooseClip, createStudentActor, studentModelURL} from '../student-model.js';
import {createStudentBody} from '../student-body.js';
import {createRemoteStudents} from '../remote-students.js';
import {createStudentAttention} from '../student-attention.js';
import {poseDown, poseCarryingPeer} from '../room-snapshots.js';

const asset = async () => {
  const bytes = await readFile(new URL('../dist/' + studentModelURL, import.meta.url));
  assert.ok(bytes.byteLength < 100 * 1024, 'animation update stays within the compressed model budget');
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
};

function advance(actor, motion, frames) {
  for (let i = 0; i < frames; i++) actor.update(1 / 60, motion);
}

function joint(root, name) {
  root.updateMatrixWorld(true);
  return root.getObjectByName(name).getWorldPosition(new Vector3());
}

test('the packed rig retains all prior clips and adds seated, fall and recovery animations', async () => {
  const model = await asset();
  assert.deepEqual(model.animations.map(clip => clip.name).sort(), [
    'carry', 'clap', 'crouch_idle', 'crouch_walk', 'dance_a', 'dance_b', 'fall', 'getup',
    'idle', 'jump', 'land', 'reach', 'run', 'sit', 'walk', 'wave',
  ]);
  assert.ok(model.scene.getObjectByName('head').isBone);
  assert.ok(model.scene.getObjectByName('handL').isBone);
  assert.equal(chooseClip({seated: true, speed: 4.3, emote: 'wave'}), 'sit');
  assert.equal(chooseClip({fallen: true, seated: true, air: true}), 'fall');
  assert.equal(chooseClip({recovering: true, seated: true, carry: true}), 'getup');
});

test('local seating uses the real rig without moving the player world anchor', async () => {
  const body = createStudentBody(await asset());
  const weights = {crouch: 0, air: 0, carry: 0, run: 0, reach: 0, land: 0};
  try {
    body.root.position.set(4, 2, 6);
    for (let i = 0; i < 40; i++) body.update(1 / 60, 0, 0, false, 0, weights, {seated: true});
    assert.equal(body.clip, 'sit');
    assert.deepEqual(body.root.position.toArray(), [4, 2, 6]);
    const surfaces = [];
    body.root.traverse(item => { if (item.isSkinnedMesh) surfaces.push(item); });
    assert.equal(surfaces.find(mesh => mesh.material.name === 'hair').visible, false);
    for (const name of ['face', 'features']) {
      assert.equal(surfaces.find(mesh => mesh.material.name === name).visible, false);
    }
    assert.equal(surfaces.find(mesh => mesh.material.name === 'skin').visible, true);
    const hip = joint(body.root, 'hips');
    const knee = joint(body.root, 'shinL');
    const ankle = joint(body.root, 'footL');
    assert.ok(hip.y > 2.45 && hip.y < 2.58, 'seated pelvis is lowered');
    assert.ok(knee.z < hip.z - .35 && ankle.y > 2.02 && ankle.y < 2.12, 'bent knee advances without sinking foot');
    body.update(1 / 60, .05, 0, false, 0, weights);
    assert.notEqual(body.clip, 'getup', 'seated exit does not play prone recovery');
  } finally { body.dispose(); }
});

test('fall settles, recovery plays once, and reset does not replay it', async () => {
  const actor = createStudentActor(await asset());
  try {
    advance(actor, {fallen: true, emote: 'wave'}, 90);
    assert.equal(actor.clip, 'fall');
    assert.equal(actor.needsFrame, false, 'clamped pose does not request another render');
    assert.ok(joint(actor.root, 'head').y < .5);
    assert.ok(joint(actor.root, 'footL').y < .3, 'settled feet are not held up in the air');
    actor.update(1 / 60, {});
    assert.equal(actor.clip, 'getup');
    assert.equal(actor.needsFrame, true);
    advance(actor, {speed: 1.4}, 70);
    assert.equal(actor.clip, 'walk');
    advance(actor, {}, 20);
    assert.equal(actor.clip, 'idle');
    actor.update(1 / 60, {fallen: true, air: true});
    actor.stop();
    actor.update(1 / 60, {});
    assert.equal(actor.clip, 'idle');
  } finally { actor.dispose(); }
});

test('distance-based sampling preserves one-shot fall and recovery time', async () => {
  const far = createStudentActor(await asset());
  const interval = .12, frame = 1 / 60;
  try {
    far.update(frame, {fallen: true}, interval);
    assert.equal(far.clip, 'fall', 'new poses start before a far sample is due');
    const firstSample = far.mixer.time;
    far.update(frame, {fallen: true}, interval);
    assert.equal(far.mixer.time, firstSample, 'same far pose does not sample every frame');
    for (let i = 0; i < 85; i++) far.update(frame, {fallen: true}, interval);
    assert.equal(far.needsFrame, false, 'fall is clamped, not looping');
    const beforeStand = far.mixer.time;
    far.update(frame, {speed: 1.4}, interval);
    assert.equal(far.clip, 'getup', 'first recovery pose starts immediately');
    assert.ok(far.mixer.time > beforeStand);
    for (let i = 0; i < 78; i++) far.update(frame, {speed: 1.4}, interval);
    assert.equal(far.clip, 'walk', 'cadence cannot restart or permanently hold recovery');
  } finally { far.dispose(); }
});

test('the local rig can recover after a physical fall without ticking while hidden', async () => {
  const body = createStudentBody(await asset());
  const weights = {crouch: 0, air: 0, carry: 0, reach: 0};
  try {
    body.root.position.set(4, 2, 6);
    body.recoverFromFall();
    assert.equal(body.clip, 'getup');
    assert.ok(joint(body.root, 'head').y < 2.5, 'first blended frame starts in the prone pose');
    assert.equal(body.update(1 / 60, 0, 0, false, 0, weights), true);
    for (let i = 0; i < 80; i++) body.update(1 / 60, 0, 0, false, 0, weights);
    assert.equal(body.clip, 'idle');
    assert.equal(body.update(1 / 60, 0, 0, false, 0, weights), false);
    assert.deepEqual(body.root.position.toArray(), [4, 2, 6]);

    body.recoverFromFall();
    assert.equal(body.clip, 'getup', 'another successful stand can start a fresh recovery');
    body.reset();
    assert.equal(body.update(1 / 60, 0, 0, false, 0, weights), false);
    assert.equal(body.clip, 'idle', 'reset does not replay recovery');
  } finally { body.dispose(); }
});

test('accepted remote events lower and raise the packed rig without rotating its root', async () => {
  const scene = new Group();
  const students = createRemoteStudents(scene, null, await asset());
  const host = {id: 'a1', pose: [2, 0, 3, 0]};
  const guest = {id: 'b2', pose: [3, 0, 3, 0]};
  const t0 = performance.now();
  const frame = 1 / 60;
  const play = (from, to) => {
    for (let i = from; i <= to; i++) students.update(frame, t0 + i * 1000 * frame);
  };
  try {
    students.sync([host, guest], guest.id, t0, t0, 1);
    const standingHead = joint(scene, 'head').y;
    const fallPose = [2.25, 0, 2.7, .45];
    students.fall(host.id, fallPose);
    play(1, 62);
    assert.equal(students.review()[0].clip, 'fall');
    assert.equal(students.review()[0].tilt, 0);
    assert.deepEqual(students.review()[0].position, fallPose.slice(0, 3),
      'the server fall anchor supersedes motion buffered before the impact');
    assert.ok(joint(scene, 'head').y < standingHead - .75, 'actual rendered bone lowers');
    students.stand(host.id, host.pose);
    play(63, 63);
    assert.equal(students.review()[0].clip, 'getup');
    play(64, 160);
    assert.equal(students.review()[0].clip, 'idle');
    assert.ok(joint(scene, 'head').y > standingHead - .15, 'actual bone returns to standing height');
  } finally { students.dispose(); }
});

test('furniture grip reuses both authored arms while feet keep stepping and release restores walk', async () => {
  const model = await asset();
  const body = createStudentBody(model);
  const weights = {crouch: 0, air: 0, carry: 1, reach: 0};
  try {
    for (let i = 0; i < 25; i++) body.update(1 / 60, 0, 0, false, 0, weights, {gripping: true});
    assert.equal(body.clip, 'carry');
    const hands = ['handL', 'handR'].map(name => joint(body.root, name));
    const foot = joint(body.root, 'footL');
    for (let i = 0; i < 28; i++) body.update(1 / 60, 1.15 / 60, 0, false, 0, weights, {gripping: true});
    assert.equal(body.clip, 'grip_walk');
    for (const [index, name] of ['handL', 'handR'].entries()) {
      assert.ok(joint(body.root, name).distanceTo(hands[index]) < .24, 'the hand stays near its authored grip');
    }
    assert.ok(joint(body.root, 'footL').distanceTo(foot) > .06, 'foot uses the original walk track');
    body.update(1 / 60, -1.15 / 60, 0, false, 1, {...weights, crouch: 1}, {gripping: true});
    assert.equal(body.clip, 'grip_crouch_walk');
    body.update(1 / 60, 1.15 / 60, 0, false, 0, weights);
    assert.equal(body.clip, 'walk');
  } finally { body.dispose(); }
});

test('only the server-owned heavy grip adds the arm pose to moving remote students', async () => {
  const scene = new Group();
  const students = createRemoteStudents(scene, null, await asset());
  const self = {id: 'a1', pose: [2, 0, 3, 0]};
  const peer = {id: 'b2', pose: [3, 0, 3, 0]};
  const t0 = performance.now();
  try {
    students.sync([self, peer], self.id, t0, t0);
    students.setCarrying(new Set(), new Set([peer.id]));
    for (let i = 1; i < 35; i++) {
      const arrival = t0 + i * 50;
      students.sync([self, {...peer, pose: [3, 0, 3 - i * .055, 0]}], self.id, arrival, arrival);
      students.update(.05, arrival);
    }
    assert.equal(students.review()[0].clip, 'grip_walk');
    students.setCarrying(new Set([peer.id]));
    students.update(.05, t0 + 35 * 50);
    assert.equal(students.review()[0].clip, 'walk', 'a light hand-held item keeps its former locomotion');
  } finally { students.dispose(); }
});

test('nearby pupils turn head first and release the whole upper body for other poses', async () => {
  const model = createStudentActor(await asset());
  const layer = createStudentAttention(model.root, 42);
  const head = model.root.getObjectByName('head');
  const chest = model.root.getObjectByName('chest');
  const hand = joint(model.root,'handL'), shoe = joint(model.root,'footL');
  const bones = [];
  model.root.traverse(node => { if (node.isBone) bones.push([node,node.quaternion.clone()]); });
  const restored = () => {
    for (const [bone,q] of bones) assert.ok(bone.quaternion.equals(q),bone.name);
  };
  try {
    for (let i=0;i<90;i++) {
      layer.pose(1/60, -Math.PI+.15, Math.PI-.15, 0, 4, 'idle');
      assert.ok(head.rotation.y > chest.rotation.y && head.rotation.y < .3);
      assert.ok(joint(model.root,'footL').equals(shoe));
      if (i===89) assert.ok(joint(model.root,'handL').distanceTo(hand)>.01);
      layer.restore();
      restored();
    }
    for (const clip of ['fall','getup','carry','grip_walk','wave','jump',null]) {
      layer.pose(.04,1,0,0,4,clip);
      restored();
    }
    layer.pose(.04,1,0,0,225,'idle');
    restored();
  } finally { model.dispose(); }
});

test('authoritative pose snapshots recover a remote rig without the one-shot stand event', async () => {
  const scene = new Group();
  const students = createRemoteStudents(scene, null, await asset());
  const observer = {id: 'a1', pose: [2, 0, 3, 0]};
  const down = {id: 'b2', pose: [3.19, 0, 2.7, .25], body: poseDown};
  const up = {...down, pose: [3.30, 0, 2.8, .40], body: 0};
  const t0 = performance.now();
  const snapshot = (peer, ms) => students.sync([observer, peer], observer.id, 1000 + ms, t0 + ms, 1, true);
  try {
    snapshot({...down, body: 0}, 0);
    snapshot(down, 100);
    students.update(.016, t0 + 110);
    assert.equal(students.review()[0].clip, 'fall');
    for (let i = 1; i <= 120; i++) students.update(.016, t0 + 110 + i * 16);
    assert.equal(students.review()[0].clip, 'fall', 'render-time fallback does not stand an authoritative body early');
    assert.equal(students.review()[0].falling, true);
    snapshot(up, 2050);
    students.update(.016, t0 + 2066);
    assert.equal(students.review()[0].falling, false, 'the new snapshot supersedes the legacy event latch');
    assert.equal(students.review()[0].clip, 'getup');
    assert.deepEqual(students.review()[0].position, up.pose.slice(0, 3), 'get up at accepted feet, not old interpolation');
    snapshot(down, 2000);
    assert.equal(students.review()[0].falling, false, 'do not replay an older falling snapshot');
  } finally { students.dispose(); }
});


test('accepted moving carrier uses the authored carrying arms and releases on drop', async () => {
  const scene = new Group(), students = createRemoteStudents(scene, null, await asset());
  const observer = {id:'a1',pose:[2,0,3,0]}, t0=performance.now();
  const step=(frame,body)=>{
    const time=t0+frame*50;
    students.sync([observer,{id:'b2',pose:[3,0,3-frame*.055,0],body}],observer.id,time,time,1,true);
    students.update(.05,time);
  };
  try {
    for(let i=0;i<27;i++) step(i,poseCarryingPeer);
    assert.equal(students.review()[0].clip,'grip_walk');
    for(let i=27;i<43;i++) step(i,0);
    assert.equal(students.review()[0].clip,'walk', 'drop restores empty-hand locomotion');
  } finally { students.dispose(); }
});
