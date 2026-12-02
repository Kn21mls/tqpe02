import assert from 'node:assert/strict';
import test from 'node:test';
import {Mesh, MeshBasicMaterial, PlaneGeometry, Raycaster, Scene, Vector3} from 'three';
import {createSoloSession} from '../solo.js';

test('solo fills the room, scores each flight once and clears the session on exit', () => {
  const scene = new Scene();
  const floor = new Mesh(new PlaneGeometry(100, 100), new MeshBasicMaterial());
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  scene.updateMatrixWorld(true);
  const ray = new Raycaster();
  const views = [{id: 'start', position: [0, 1.24, 0]}];
  const updates = [];
  const start = () => createSoloSession({
    scene, views, entry: views[0].id, onStatus: status => updates.push(status),
    hit(position, direction, distance) {
      ray.set(position, direction);
      ray.far = distance;
      return ray.intersectObject(floor)[0];
    },
  });
  const initial = {bots: 7, throws: 0, bestDistance: null, lastDistance: null, inFlight: false};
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
  assert.deepEqual(updates.at(-1), {bots: 7, throws: 2, bestDistance: first.lastDistance, lastDistance: 0, inFlight: false});
  game.dispose();
  assert.deepEqual(scene.children, [floor]);

  const secondGame = start();
  assert.deepEqual(updates.at(-1), initial);
  secondGame.update(1 / 60, undefined, startPoint);
  secondGame.throwPlane(startPoint, horizontal);
  for (let i = 0; i < 660; i++) secondGame.update(1 / 60, undefined, startPoint);
  assert.ok(updates.some(update => update.challenger));
  assert.ok(updates.at(-1).botDistance > 0);
  assert.equal(updates.at(-1).throws, 1);
  assert.equal(updates.at(-1).lastDistance, first.lastDistance);
  secondGame.dispose();
  floor.geometry.dispose();
  floor.material.dispose();
});
