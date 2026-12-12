import {createUnknownStudent} from '../unknown-student.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import {Group, Mesh, MeshBasicMaterial, PlaneGeometry, PerspectiveCamera, Raycaster, Scene, Vector3} from 'three';
import {createSoloSession} from '../solo.js';

test('free play scores each flight once and clears the session on exit', () => {
  const scene = new Scene();
  const floor = new Mesh(new PlaneGeometry(100, 100), new MeshBasicMaterial());
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  scene.updateMatrixWorld(true);
  const ray = new Raycaster();
  const views = [{id: 'start', position: [0, 1.24, 0]}];
  const updates = [];
  const start = () => createSoloSession({
    scene, onStatus: status => updates.push(status),
    hit(position, direction, distance) {
      ray.set(position, direction);
      ray.far = distance;
      return ray.intersectObject(floor)[0];
    },
  });
  const initial = {throws: 0, bestDistance: null, lastDistance: null, inFlight: false};
  const game = start();
  assert.deepEqual(updates, [initial]);

  const startPoint = new Vector3(...views[0].position);
  const horizontal = new Vector3(0, 0, -1);
  game.throwPlane(startPoint, horizontal);
  game.throwPlane(startPoint, horizontal);
  assert.equal(updates.length, 2);
  assert.equal(updates.at(-1).inFlight, true);
  for (let i = 0; i < 320; i++) game.update(1 / 60);
  const first = updates.at(-1);
  assert.equal(first.throws, 1);
  assert.equal(first.inFlight, false);
  assert.ok(first.lastDistance > 0);
  assert.equal(first.bestDistance, first.lastDistance);

  game.throwPlane(startPoint, new Vector3(0, -1, 0));
  for (let i = 0; i < 320; i++) game.update(1 / 60);
  assert.deepEqual(updates.at(-1), {throws: 2, bestDistance: first.lastDistance, lastDistance: 0, inFlight: false});
  game.dispose();
  assert.deepEqual(scene.children, [floor]);

  const secondGame = start();
  assert.deepEqual(updates.at(-1), initial);
  secondGame.dispose();
  floor.geometry.dispose();
  floor.material.dispose();
});

test('the observer vanishes at 0.2 seconds of continuous unobstructed gaze', () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(72, 16 / 9, .1, 100);
  camera.position.y = 1.52;
  camera.updateMatrixWorld();
  let blocked = false;
  const observer = new Group();
  const student = createUnknownStudent(scene, {root: observer}, (point, direction) => {
    if (direction.y === -1) return {point: new Vector3(point.x, 0, point.z)};
    if (blocked && direction.y < .3) return {distance: 1};
  }, {random: () => .025});
  assert.equal(observer.visible, false);
  blocked = true;
  student.update(27, camera, 1.52);
  assert.equal(observer.visible, false);
  blocked = false;
  student.update(4, camera, 1.52);
  assert.equal(observer.visible, true);
  const peripheral = observer.position.clone().add(new Vector3(0, 1.28, 0)).project(camera);
  assert.ok(Math.abs(peripheral.x) >= .70 && Math.abs(peripheral.x) <= 1.09);
  const position = observer.position.clone();
  camera.lookAt(position.clone().add(new Vector3(0, 1.28, 0)));
  camera.updateMatrixWorld();
  student.update(.01, camera, 1.52);
  student.update(.12, camera, 1.52);
  assert.equal(observer.visible, true);
  assert.ok(observer.position.equals(position));
  blocked = true;
  student.update(.3, camera, 1.52);
  assert.equal(observer.visible, true);
  blocked = false;
  student.update(.01, camera, 1.52);
  student.update(.19, camera, 1.52);
  assert.equal(observer.visible, true);
  student.update(.01, camera, 1.52);
  assert.equal(observer.visible, false);
  student.dispose();
  assert.equal(scene.children.length, 0);
});

test('the observer can shift offscreen and leaves only two quiet step cues', () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera(72, 16 / 9, .1, 100);
  camera.position.y = 1.62;
  camera.updateMatrixWorld(true);
  const root = new Group();
  const footsteps = [];
  const observer = createUnknownStudent(scene, {root}, (point, heading) => {
    if (heading.y === -1) return {point: new Vector3(point.x, 0, point.z)};
  }, {random: () => .025, onStep: at => footsteps.push(at.clone()),
    onRecognized: () => assert.fail('offscreen changes must be silent on the tape')});
  try {
    observer.update(25, camera, 1.62);
    assert.equal(root.visible, true);
    const initial = root.position.clone();
    camera.lookAt(0, 1.62, 1);
    camera.updateMatrixWorld(true);
    observer.update(.9, camera, 1.62);
    assert.ok(root.position.distanceTo(initial) > 1.4);
    observer.update(.36, camera, 1.62);
    observer.update(.49, camera, 1.62);
    observer.update(2, camera, 1.62);
    assert.equal(footsteps.length, 2);
    assert.ok(footsteps.every(point => point.equals(root.position)));
    observer.update(12, camera, 1.62);
    assert.equal(root.visible, false);
  } finally {
    observer.dispose();
  }
});
