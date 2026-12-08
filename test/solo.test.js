import assert from 'node:assert/strict';
import test from 'node:test';
import {Mesh, MeshBasicMaterial, PlaneGeometry, PerspectiveCamera, Raycaster, Scene, Vector3} from 'three';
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
  const solo = createSoloSession({
    scene,
    hit(point, direction) {
      if (direction.y === -1) return {point: new Vector3(point.x, 0, point.z)};
      if (blocked && direction.y < .3) return {distance: 1};
    }
  });
  const [dancer, observer, plane] = scene.children[0].children;
  assert.ok([dancer, observer, plane].every(actor => !actor.visible));
  solo.update(18, camera, 1.52);
  assert.equal(observer.visible, true);
  const position = observer.position.clone();
  camera.lookAt(position.clone().add(new Vector3(0, 1.36, 0)));
  camera.updateMatrixWorld();
  solo.update(.01, camera, 1.52);
  solo.update(.12, camera, 1.52);
  assert.equal(observer.visible, true);
  assert.ok(observer.position.equals(position));
  blocked = true;
  solo.update(.3, camera, 1.52);
  assert.equal(observer.visible, true);
  blocked = false;
  solo.update(.01, camera, 1.52);
  solo.update(.19, camera, 1.52);
  assert.equal(observer.visible, true);
  solo.update(.01, camera, 1.52);
  assert.equal(observer.visible, false);
  solo.dispose();
  assert.equal(scene.children.length, 0);
});
