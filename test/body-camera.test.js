import assert from 'node:assert/strict';
import test from 'node:test';
import {createSteadyCamera} from '../camera-stagger.js';

const rest = view => [view.y, view.roll];

test('Steady camera: the gaze has no lag, only a downward step and a slight roll', () => {
  const view = createSteadyCamera();
  assert.deepEqual(Object.keys(view).filter(key => typeof view[key] === 'number'), ['y', 'roll']);
  let low = 0;
  for (let i = 0; i < 240; i++) {
    view.update(1/60, 2.4/60, 0, true, false, false, false);
    assert.ok(view.y <= 0 && view.y >= -.0285 && Math.abs(view.roll) <= .0031);
    low = Math.min(low, view.y);
  }
  assert.ok(low < -.024, 'the walk can be felt');
});

test('Steady camera: the same walk looks the same at 30, 60 and 120 Hz and settles exactly', () => {
  const poses = [30, 60, 120].map(hz => {
    const view = createSteadyCamera();
    for (let i = 0; i < hz; i++) view.update(1/hz, 2.4/hz, 0, true, false, false, false);
    const pose = rest(view);
    let settled = false;
    for (let i = 0; i < hz; i++) {
      const moving = view.y !== 0 || view.roll !== 0;
      const dirty = view.update(1/hz, 0, 0, true, false, false, false);
      if (moving && !view.y && !view.roll) { assert.equal(dirty, true); settled = true; }
    }
    assert.equal(settled, true);
    assert.equal(view.update(1/hz, 0, 0, true, false, false, false), false);
    return pose;
  });
  for (const pose of poses.slice(1)) for (let i = 0; i < 2; i++) assert.ok(Math.abs(pose[i] - poses[0][i]) < 1e-9);
});

test('Steady camera: drops on the audible sole contacts of the student gait', () => {
  for (const [name, duration, marker] of [['walk', 1, 92/240], ['grip_walk', 1, 92/240], ['run', 2/3, 94/240]]) {
    const view = createSteadyCamera(), clip = {name, duration};
    const action = {getClip: () => clip, getEffectiveWeight: () => 1, time: 0};
    const drops = [];
    for (let i = 0; i <= 180; i++) {
      action.time = ((marker + i/120) % 1) * duration;
      view.update(1/120, .02, 0, true, false, name === 'run', false, action);
      if (i >= 60 && i % 30 === 0) drops.push(view.y);
    }
    assert.ok(drops[0] < -.027 && drops[2] < -.027 && drops[4] < -.027);
    assert.ok(Math.abs(drops[1]) < .001 && Math.abs(drops[3]) < .001);
  }
});

test('Steady camera: landing and stairs cushion downward, cuts and air travel reset', () => {
  const view = createSteadyCamera();
  view.update(1/60, .04, 0, true, true, false, false);
  assert.ok(view.y < -.03);
  view.reset();
  view.update(1/60, .04, .16, true, false, false, false);
  assert.ok(view.y < -.04 && view.y >= -.052);
  view.update(1/60, 2, 0, true, false, false, false);
  assert.deepEqual(rest(view), [0, 0]);
  for (let i = 0; i < 60; i++) view.update(1/60, .05, 0, false, false, true, false);
  assert.deepEqual(rest(view), [0, 0]);
  for (const dt of [0, NaN, .2]) view.update(dt, 0, 0, true, false, false, false);
  assert.deepEqual(rest(view), [0, 0]);
});
