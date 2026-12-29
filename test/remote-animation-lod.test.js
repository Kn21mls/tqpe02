import assert from 'node:assert/strict';
import test from 'node:test';
import {AnimationClip, AnimationMixer, Group, NumberKeyframeTrack, Vector3} from 'three';
import {createRemoteStudents} from '../remote-students.js';
import {poseDown} from '../room-snapshots.js';
import {createStudentActor} from '../student-model.js';

const dt = 1 / 60;
const gltf = {scene: new Group(), animations: ['idle', 'walk', 'jump', 'land'].map(name =>
  new AnimationClip(name, 2, [new NumberKeyframeTrack('.position[y]', [0, 2], [0, 1])]))};

test('distant skeletal sampling flushes elapsed time and immediately applies jump and land', () => {
  const student = createStudentActor(gltf);
  try {
    for (let frame = 0; frame < 3; frame++) student.update(dt, {}, 1 / 15);
    assert.equal(student.mixer.time, 0);
    student.update(dt, {}, 1 / 15);
    assert.ok(Math.abs(student.mixer.time - 4 * dt) < 1e-9);
    student.update(dt, {air: true}, 1 / 15);
    assert.equal(student.clip, 'jump');
    student.update(dt, {air: false}, 1 / 15);
    assert.equal(student.clip, 'land');
    assert.ok(Math.abs(student.mixer.time - 6 * dt) < 1e-9);
    student.update(dt, {}, 1 / 15);
    student.update(dt, {});
    assert.ok(Math.abs(student.mixer.time - 8 * dt) < 1e-9, 'near animation resumes without losing time');
  } finally { student.dispose(); }
});

test('distance cadence preserves position playback, handles missing self pose and removes omitted players', t => {
  const original = AnimationMixer.prototype.update;
  let samples = 0;
  t.mock.method(AnimationMixer.prototype, 'update', function(delta) {
    samples++;
    return original.call(this, delta);
  });
  const students = createRemoteStudents(new Group(), null, gltf);
  const self = {id: 'self', pose: [0, 0, 0, 0]};
  const far = {id: 'fa', pose: [26, 0, 0, 0]};
  try {
    students.sync([self, far], self.id, 0, 0);
    students.sync([self, {...far, pose: [27, 0, 0, 0]}], self.id, 100, 100);
    const initial = students.positionOf(far.id).x;
    students.update(dt, 116);
    assert.ok(students.positionOf(far.id).x > initial, 'translation updates before the first skeletal sample');
    // Initial interpolation can switch the clip once and force a first sample.
    samples = 0;
    for (let frame = 1; frame <= 24; frame++) students.update(dt, 116 + frame * 1000 * dt);
    assert.ok(samples >= 6 && samples < 12, `expected ~15 Hz with motion transitions; got ${samples}/24`);

    samples = 0;
    students.sync([{...self, pose: null}, far], self.id, 520, 520);
    for (let frame = 1; frame <= 8; frame++) students.update(dt, 520 + frame * 1000 * dt);
    assert.ok(samples >= 8, 'fallback remains full-rate when viewer pose is unavailable');

    students.sync([self], self.id, 700, 700);
    assert.equal(students.positionOf(far.id), undefined, 'filtered peers do not leave cached actors');
  } finally { students.dispose(); }
});

const grounded = {...gltf, animations: [...gltf.animations, ...['fall', 'getup'].map(name =>
  new AnimationClip(name, .6, [new NumberKeyframeTrack('.position[y]', [0, .6], [0, 1])]))]};
const near = {id: '00', pose: [0, 0, 0, 0]};
const far = {id: 'fa', pose: [27, 0, 0, 0]};

test('accepted remote fall and stand use the clips even when events arrive between frames', () => {
  const students = createRemoteStudents(new Group(), null, grounded);
  try {
    const now = performance.now();
    students.sync([near, far], near.id, now, now, 1);
    students.fall(far.id);
    assert.equal(students.review()[0].clip, 'fall');
    students.stand(far.id, far.pose);
    students.update(dt, now + dt * 1000);
    assert.equal(students.review()[0].clip, 'getup');
    for (let i = 2; i <= 65; i++) {
      if (i === 15) students.stand(far.id, far.pose);
      students.update(dt, now + i * dt * 1000);
    }
    assert.equal(students.review()[0].clip, 'idle', 'a duplicate stand does not restart getup');
  } finally { students.dispose(); }
});

test('a remote late-join down pose plays fall without a root tilt; a new round clears it', () => {
  const students = createRemoteStudents(new Group(), null, grounded);
  try {
    const now = performance.now();
    students.sync([near, {...far, body: poseDown}], near.id, now, now, 1);
    students.update(dt, now + 16);
    assert.equal(students.review()[0].clip, 'fall');
    assert.equal(students.review()[0].tilt, 0);
    students.sync([near, far], near.id, now + 50, now + 50, 2);
    students.update(dt, now + 66);
    assert.equal(students.review()[0].clip, 'idle', 'round change does not play old getup');
    assert.equal(students.sync([near, {...far, body: poseDown}], near.id, now + 30, now + 80, 1), false);
    students.update(dt, now + 82);
    assert.equal(students.review()[0].clip, 'idle', 'outdated round snapshot is ignored');
  } finally { students.dispose(); }
});

test('procedural and old-model remote players keep the existing fall tilt fallback', () => {
  for (const model of [null, gltf]) {
    const students = createRemoteStudents(new Group(), null, model);
    try {
      const now = performance.now();
      students.sync([near, far], near.id, now, now, 1);
      students.fall(far.id);
      students.update(dt, now + 16);
      const down = students.review()[0].tilt;
      assert.ok(down > 0);
      students.stand(far.id, far.pose);
      students.update(dt, now + 32);
      assert.ok(students.review()[0].tilt < down);
      assert.notEqual(students.review()[0].clip, 'getup');
    } finally { students.dispose(); }
  }
});

test('accepted stand discards buffered fallen coordinates before recovery', () => {
  const students = createRemoteStudents(new Group(), null, grounded);
  const start = performance.now();
  const standing = [26, 0, 2, .5];
  try {
    students.sync([near, far], near.id, 100, start, 1);
    students.fall(far.id);
    students.sync([near, {...far, body: poseDown}], near.id, 150, start + 50, 1);
    students.update(dt, start + 51);
    assert.equal(students.review()[0].clip, 'fall');

    students.stand(far.id, standing);
    students.update(dt, start + 67);
    assert.equal(students.review()[0].clip, 'getup');
    assert.deepEqual(students.positionOf(far.id).toArray(), standing.slice(0, 3),
      'first recovery frame must not snap back to the buffered fallen position');
    assert.equal(students.sync([near, {...far, body: poseDown}], near.id, 140, start + 70, 1), false);
    students.update(dt, start + 83);
    assert.deepEqual(students.positionOf(far.id).toArray(), standing.slice(0, 3));

    const moved = [25, 0, 2, .5];
    students.sync([near, {...far, pose: moved, body: 0}], near.id, 200, start + 100, 1);
    for (let i = 6; i <= 70; i++) students.update(dt, start + i * dt * 1000);
    assert.deepEqual(students.positionOf(far.id).toArray(), moved.slice(0, 3), 'later movement still plays');
    assert.equal(students.review()[0].clip, 'idle');
  } finally { students.dispose(); }
});

test('nobody sees the inside of a head: the body goes by the camera, not by the room\'s later word', () => {
  const scene = new Group(), students = createRemoteStudents(scene, null, grounded);
  const start = performance.now(), [x, y, z] = far.pose;
  const shown = here => {
    students.update(dt, start + 16, here);
    let root;
    scene.traverse(node => { if (!root && node.position.x === x) root = node; });
    return root.visible;
  };
  try {
    students.sync([near, far], near.id, 100, start, 1);
    assert.equal(shown(undefined), true, 'the room still has this player far away');
    assert.equal(shown(new Vector3(x + .1, y, z)), false);
    assert.equal(shown(new Vector3(x + .33, y, z)), false, 'no flicker at the edge');
    assert.equal(shown(new Vector3(x + .4, y, z)), true);
    assert.equal(shown(new Vector3(x + .33, y, z)), true);
  } finally { students.dispose(); }
});
