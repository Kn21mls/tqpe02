import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene} from 'three';
import {createSchoolPhysics, preparePhysics} from '../school-physics.js';
import {createHoopChallenge} from '../hoop-challenge.js';

function localStore(values = []) {
  const state = new Map(values);
  return {getItem: key => state.get(key), setItem: (key, value) => state.set(key, value)};
}

function timed(storage) {
  let now = 0;
  const run = createHoopChallenge(storage, () => now);
  run.setActive(true);
  return Object.assign(run, {elapse(ms) { now += ms; return run.tick(); }, skip(ms) { now += ms; }});
}

test('only an explicitly started three-hoop attempt records a new best', () => {
  const storage = localStore();
  const run = timed(() => storage);
  assert.equal(run.score(), false);
  assert.equal(run.elapse(100000), false);
  run.start();
  assert.equal(run.score(), true);
  assert.equal(run.elapse(200), false);
  assert.equal(run.elapse(800), true);
  assert.equal(run.score(), true);
  run.elapse(8000);
  assert.equal(run.score(), true);
  assert.deepEqual(run.state(), {phase:'completed', hits:3, remainingSeconds:51, elapsedMs:9000, bestMs:9000});
  assert.equal(run.score(), false);
  const second = timed(() => storage);
  second.start();
  second.elapse(14000);
  for (let i = 0; i < 3; i++) second.score();
  assert.equal(second.state().bestMs, 9000);
});

test('restart and cancel reset only the attempt; expiry can never award a record', () => {
  const storage = localStore([['nis-hoop-challenge-best-ms', '11000']]);
  const run = timed(() => storage);
  run.start();
  run.elapse(35000);
  run.score();
  run.start();
  assert.deepEqual(run.state(), {phase:'running', hits:0, remainingSeconds:60, elapsedMs:1, bestMs:11000});
  run.score(); run.score();
  run.elapse(60000);
  assert.equal(run.score(), false);
  assert.equal(run.state().phase, 'expired');
  assert.equal(run.state().bestMs, 11000);
  run.cancel();
  assert.equal(run.state().phase, 'idle');
  assert.equal(run.state().hits, 0);
});

test('invalid record, storage errors, and stale records from another tab are harmless', () => {
  const storage = localStore([['nis-hoop-challenge-best-ms', '60000']]);
  const run = timed(() => storage);
  assert.equal(run.state().bestMs, null);
  storage.setItem('nis-hoop-challenge-best-ms','5200');
  run.start();
  run.elapse(9000);
  for (let i = 0; i < 3; i++) run.score();
  assert.equal(run.state().bestMs, 5200);
  assert.equal(storage.getItem('nis-hoop-challenge-best-ms'), '5200');
  const denied = timed(() => { throw Error('disabled storage'); });
  denied.start(); denied.elapse(8000);
  for (let i = 0; i < 3; i++) denied.score();
  assert.equal(denied.state().bestMs, 8000);
});

test('late frames count visible active time, never paused or hidden intervals', () => {
  const run = timed(localStore);
  run.start();
  assert.equal(run.elapse(2400), true);
  assert.equal(run.state().elapsedMs, 2400);
  run.skip(600);
  run.setActive(false);
  assert.equal(run.state().elapsedMs, 3000);
  run.skip(120000);
  assert.equal(run.tick(), false);
  assert.equal(run.score(), false);
  run.setActive(true);
  assert.equal(run.state().remainingSeconds, 57, 'resume does not add time');
  run.elapse(1000);
  assert.equal(run.state().elapsedMs, 4000);
});

test('a basket received after the deadline expires the challenge even before the next tick', () => {
  const run = timed(localStore);
  run.start();
  run.score(); run.score();
  run.skip(60000);
  assert.equal(run.score(), true, 'HUD refreshes');
  assert.equal(run.state().phase, 'expired');
  assert.equal(run.state().hits, 2);
  assert.equal(run.state().bestMs, null);
});

test('ordinary sandbox hoop points enter a challenge, and modes without a hoop cannot offer it', async () => {
  await preparePhysics();
  const scene = new Scene(), camera = new PerspectiveCamera(), ray = new Raycaster();
  const floor = new Mesh(new BoxGeometry(20, .2, 20), new MeshBasicMaterial());
  floor.position.y = -.1;
  scene.add(floor);
  scene.updateMatrixWorld(true);
  const run = timed(localStore);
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
    camera.position.y -= 1.3;
    camera.lookAt(rim.position.x, rim.position.y - 1, rim.position.z);
    camera.updateMatrixWorld(true);
    step(180);
    assert.equal(run.state().hits, 0, 'holding a ball through rim height does not score');
    camera.position.y += 1.3;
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

test('finding a ball costs no play time and a loose ball cannot start a round', () => {
  const run = timed(localStore);
  run.prepare();
  run.elapse(85000);
  assert.equal(run.state().phase, 'ready');
  assert.equal(run.score(), false);
  run.start();
  run.elapse(1000);
  assert.equal(run.state().remainingSeconds, 59);
  assert.equal(run.state().hits, 0);
});
