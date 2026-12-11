import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene} from 'three';
import {createSchoolPhysics, preparePhysics} from '../school-physics.js';
import {bottleFlipLaunch, bottleUpright, createBottleFlip} from '../bottle-flip.js';

const resting = {upright: 1, supported: true, speed: .03, spin: .09};
const invertedInFlight = {upright: -1, supported: false, speed: 1, spin: 8};
function flip(tracker, bottle, sample = resting) {
  tracker.start(bottle);
  assert.equal(tracker.update(.1, invertedInFlight), null);
  assert.equal(tracker.update(.2, sample), null);
  return tracker.update(.11, sample);
}

test('charge produces more lift and spin along the same facing, without setting orientation', () => {
  const direction = {x: 3, y: -4, z: -4};
  const low = bottleFlipLaunch(direction, 0), full = bottleFlipLaunch(direction, 1);
  assert.ok(Math.abs(low.linear.x / low.linear.z + .75) < 1e-9);
  assert.ok(full.linear.y > low.linear.y);
  assert.ok(Math.hypot(full.angular.x, full.angular.z) > Math.hypot(low.angular.x, low.angular.z));
  assert.ok(Math.abs(full.angular.x * full.linear.x + full.angular.z * full.linear.z) < 1e-9);
  assert.deepEqual(bottleFlipLaunch(direction, 2), full);
  assert.equal(bottleUpright({x: 0, y: 1, z: 0}), 1);
  assert.equal(bottleUpright({x: 1, y: 0, z: 0}), -1);
});

test('inverted during flight, continuously stable, base-down landing scores once and grows the streak', () => {
  const tracker = createBottleFlip(1), bottle = {};
  assert.deepEqual(flip(tracker, bottle), {streak: 1, best: 1, outcome: 'landed'});
  assert.equal(tracker.update(.6, resting), null);
  assert.deepEqual(flip(tracker, bottle), {streak: 2, best: 2, outcome: 'landed'});
  assert.deepEqual(flip(tracker, bottle, {...resting, upright: 0}), {streak: 0, best: 2, outcome: 'missed'});
  assert.deepEqual(flip(tracker, bottle, {...resting, upright: -1}), {streak: 0, best: 2, outcome: 'missed'});
});

test('airborne upright, high spin and contact interrupted by a bounce do not score', () => {
  const tracker = createBottleFlip(), bottle = {};
  tracker.start(bottle);
  assert.equal(tracker.update(.1, invertedInFlight), null);
  assert.equal(tracker.update(1, {...resting, supported: false}), null);
  assert.equal(tracker.update(.21, resting), null);
  assert.equal(tracker.update(.02, {...resting, spin: 2}), null);
  assert.equal(tracker.update(.21, resting), null);
  assert.deepEqual(tracker.update(.11, resting), {streak: 1, best: 1, outcome: 'landed'});
});

test('dropping upright without inversion, reclaiming, or timing out does not score', () => {
  const tracker = createBottleFlip(4), bottle = {};
  tracker.start(bottle);
  assert.deepEqual(tracker.update(.35, resting), {streak: 0, best: 4, outcome: 'missed'});
  tracker.start(bottle);
  assert.equal(tracker.cancel({}), null);
  assert.deepEqual(tracker.cancel(bottle), {streak: 0, best: 4, outcome: 'missed'});
  tracker.start(bottle);
  assert.deepEqual(tracker.update(6, invertedInFlight), {streak: 0, best: 4, outcome: 'missed'});
});

test('the shared sandbox physically flips a bottle in Free Play and does not score outside it', async () => {
  await preparePhysics();
  const scene = new Scene();
  const floor = new Mesh(new BoxGeometry(18, .2, 18), new MeshBasicMaterial());
  floor.position.y = -.1;
  scene.add(floor);
  scene.updateMatrixWorld(true);
  const meshes = [floor];
  const ray = new Raycaster();
  const camera = new PerspectiveCamera();
  camera.position.y = 1.62;
  camera.updateMatrixWorld(true);
  const hit = (position, direction, distance) => {
    ray.set(position, direction);
    ray.far = distance;
    return ray.intersectObjects(meshes, false)[0];
  };

  try {
    for (const activities of [true, false]) {
      const results = [];
      const sandbox = createSchoolPhysics({
        scene, meshes, doors: new Map(), camera, hit, activities, bottleBest: 2,
        onBottleFlip: state => results.push(state),
      });
      try {
        assert.equal(sandbox.equip('bottle'), true);
        const bottle = scene.children.at(-1);
        assert.equal(sandbox.heldInfo().bottleFlip, activities);
        assert.equal(sandbox.charge(0), true);
        sandbox.throw(240);
        let upsideDown = false;
        for (let i = 0; i < 155; i++) {
          sandbox.update(1 / 60, 1.62);
          upsideDown ||= bottleUpright(bottle.quaternion) < -.35;
        }
        if (activities) {
          assert.equal(upsideDown, true);
          assert.ok(bottleUpright(bottle.quaternion) > .956);
          assert.deepEqual(results, [
            {streak: 0, best: 2, outcome: 'flight'},
            {streak: 1, best: 2, outcome: 'landed'},
          ]);
        } else assert.deepEqual(results, []);
        assert.equal(sandbox.heldInfo(), null);
      } finally {
        sandbox.dispose();
      }
    }
  } finally {
    floor.geometry.dispose();
    floor.material.dispose();
  }
});
