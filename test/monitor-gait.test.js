import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {createMonitorGait} from '../monitor-gait.js';

function walk(speed, seconds, {rushing = false, yaw = 0, fps = 60, gait = createMonitorGait(), feet = new Vector3()} = {}) {
  const frames = [];
  for (let i = 0; i < seconds * fps; i++) {
    const step = speed / fps, dx = -Math.sin(yaw) * step, dz = -Math.cos(yaw) * step;
    feet.x += dx; feet.z += dz;
    gait.update(1 / fps, feet, yaw, dx, dz, {rushing});
    frames.push({z: feet.z, dip: gait.dip, roll: gait.roll, landed: gait.landed, hands: gait.hands.map(h => ({p: h.at.clone(), down: h.down}))});
  }
  return {frames, gait, feet};
}
test('a palm that carries weight never slides, at any pace or frame rate', () => {
  for (const [speed, rushing] of [[1, false], [3.6, false], [6, true]]) for (const fps of [30, 60, 144]) {
    const {frames} = walk(speed, 4, {rushing, fps});
    for (let i = 1; i < frames.length; i++) for (const h of [0, 1])
      if (frames[i].hands[h].down && frames[i - 1].hands[h].down)
        assert.equal(frames[i].hands[h].p.distanceTo(frames[i - 1].hands[h].p), 0);
  }
});
test('hands alternate at a heavy cadence and stay within reach of the shoulders', () => {
  const {frames} = walk(3.6, 6);
  const order = [];
  frames.slice(60).forEach((f, i, all) => { if (i) for (const h of [0, 1]) if (f.hands[h].down && !all[i - 1].hands[h].down) order.push(h); });
  assert.ok(order.length / 5 > 2.4 && order.length / 5 < 4, 'steps a second ' + order.length / 5);
  assert.ok(order.every((h, i) => !i || h !== order[i - 1]));
  for (const f of frames.slice(60)) for (const {p} of f.hands) {
    const ahead = f.z - p.z;
    assert.ok(ahead > -.05 && ahead < 1.46, 'ahead ' + ahead);
  }
});
test('no pops: a hand in the air moves evenly, the body settles after a stop', () => {
  const run = walk(3.6, 4), {frames} = run;
  for (let i = 61; i < frames.length; i++) for (const h of [0, 1])
    assert.ok(frames[i].hands[h].p.distanceTo(frames[i - 1].hands[h].p) < .28);
  assert.ok(Math.min(...frames.map(f => f.dip)) < -.02 && Math.min(...frames.map(f => f.dip)) > -.09);
  const after = walk(0, 2, run).frames.at(-1);
  assert.ok(after.hands.every(h => h.down && Math.abs(h.p.y) < 1e-9));
  assert.ok(Math.abs(after.dip) < .001 && Math.abs(after.roll) < .01);
});
test('turning on the spot re-places the palms one at a time', () => {
  const gait = createMonitorGait(), feet = new Vector3();
  gait.update(1 / 60, feet, 0, 0, 0);
  let both = 0, lifted = 0;
  for (let i = 0; i < 180; i++) {
    gait.update(1 / 60, feet, Math.min(1.5, i / 60), 0, 0);
    const up = gait.hands.filter(h => !h.down).length;
    lifted += up > 0; both += up > 1;
  }
  assert.ok(lifted > 20 && both === 0);
  for (const h of gait.hands) assert.ok(Math.hypot(h.at.x - feet.x, h.at.z - feet.z) < 1.3);
});
