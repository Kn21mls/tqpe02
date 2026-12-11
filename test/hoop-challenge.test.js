import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene} from 'three';
import {createSchoolPhysics, preparePhysics} from '../school-physics.js';
import {createHoopChallenge} from '../hoop-challenge.js';

function localStore(values = []) {
  const state = new Map(values);
  return {getItem: key => state.get(key), setItem: (key, value) => state.set(key, value)};
}

test('only an explicitly started three-hoop attempt records a new best', () => {
  const storage = localStore();
  const run = createHoopChallenge(() => storage);
  assert.equal(run.score(), false);
  assert.equal(run.tick(100), false);
  run.start();
  assert.equal(run.score(), true);
  assert.equal(run.tick(.2), false);
  assert.equal(run.tick(.8), true);
  assert.equal(run.score(), true);
  run.tick(8);
  assert.equal(run.score(), true);
  assert.deepEqual(run.state(), {phase:'completed', hits:3, remainingSeconds:51, elapsedMs:9000, bestMs:9000});
  assert.equal(run.score(), false);
  const second = createHoopChallenge(() => storage);
  second.start();
  second.tick(14);
  for (let i = 0; i < 3; i++) second.score();
  assert.equal(second.state().bestMs, 9000);
});

test('restart and cancel reset only the attempt; expiry can never award a record', () => {
  const storage = localStore([['nis-hoop-challenge-best-ms', '11000']]);
  const run = createHoopChallenge(() => storage);
  run.start();
  run.tick(35);
  run.score();
  run.start();
  assert.deepEqual(run.state(), {phase:'running', hits:0, remainingSeconds:60, elapsedMs:1, bestMs:11000});
  run.score(); run.score();
  run.tick(60);
  assert.equal(run.score(), false);
  assert.equal(run.state().phase, 'expired');
  assert.equal(run.state().bestMs, 11000);
  run.cancel();
  assert.equal(run.state().phase, 'idle');
  assert.equal(run.state().hits, 0);
});

test('invalid record, storage errors, and stale records from another tab are harmless', () => {
  const storage = localStore([['nis-hoop-challenge-best-ms', '60000']]);
  const run = createHoopChallenge(() => storage);
  assert.equal(run.state().bestMs, null);
  storage.setItem('nis-hoop-challenge-best-ms','5200');
  run.start();
  run.tick(9);
  for (let i = 0; i < 3; i++) run.score();
  assert.equal(run.state().bestMs, 5200);
  assert.equal(storage.getItem('nis-hoop-challenge-best-ms'), '5200');
  const denied = createHoopChallenge(() => { throw Error('disabled storage'); });
  denied.start(); denied.tick(8);
  for (let i = 0; i < 3; i++) denied.score();
  assert.equal(denied.state().bestMs, 8000);
});

test('ordinary sandbox hoop points enter a challenge, and modes without a hoop cannot offer it', async () => {
  await preparePhysics();
  const scene = new Scene(), camera = new PerspectiveCamera(), ray = new Raycaster();
  const floor = new Mesh(new BoxGeometry(20, .2, 20), new MeshBasicMaterial());
  floor.position.y = -.1;
  scene.add(floor);
  scene.updateMatrixWorld(true);
  const run = createHoopChallenge(localStore);
  const meshes = [floor];
  const setup = activities => {
    camera.position.set(0,1.62,0); camera.lookAt(0,.12,-1); camera.updateMatrixWorld(true);
    return createSchoolPhysics({
      scene, meshes, doors: new Map(), camera, activities,
      hit(p, d, far) { ray.set(p,d); ray.far=far; return ray.intersectObjects(meshes, false)[0]; },
      onBasket: () => run.score(),
    });
  };
  const noHoop = setup(false);
  assert.equal(noHoop.hasHoop, false);
  noHoop.dispose();
  const sandbox = setup(true);
  const step = n => { for (let i=0; i<n; i++) sandbox.update(1/60,1.62); };
  try {
    assert.equal(sandbox.hasHoop, true);
    const rim = scene.children.find(node => node.geometry?.type === 'TorusGeometry');
    run.start();
    step(30);
    assert.equal(sandbox.grab(true), true);
    step(30);
    camera.position.copy(rim.position).y += 2.2;
    camera.lookAt(rim.position.x, rim.position.y - 1, rim.position.z);
    camera.updateMatrixWorld(true);
    step(180);
    sandbox.drop();
    step(180);
    assert.equal(run.state().hits, 1);
  } finally {
    sandbox.dispose(); floor.geometry.dispose(); floor.material.dispose();
  }
});
