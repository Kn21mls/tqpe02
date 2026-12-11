import assert from 'node:assert/strict';
import test from 'node:test';
import {lookDelta, lookSpeed} from '../touch-stick.js';

test('a resting thumb does not turn the view, a full push turns at the set speed', () => {
  assert.deepEqual(lookDelta(0, 0, 1 / 60), [0, 0]);
  assert.deepEqual(lookDelta(.1, -.1, 1 / 60), [0, 0], 'inside the dead zone');
  const [x, y] = lookDelta(1, 0, 1, 100);
  assert.ok(Math.abs(x - lookSpeed) < 1e-9 && y === 0);
});

test('small pushes stay fine, direction is kept, sensitivity scales the speed, frame time is respected', () => {
  const [half] = lookDelta(.5, 0, 1, 100);
  assert.ok(half > 0 && half < lookSpeed * .3, 'half a push is well under half the speed: ' + half);
  assert.ok(lookDelta(-1, 0, 1)[0] < 0 && lookDelta(0, -1, 1)[1] < 0);
  assert.ok(Math.abs(lookDelta(1, 0, 1, 200)[0] - 2 * lookSpeed) < 1e-9);
  assert.ok(Math.abs(lookDelta(1, 0, 1 / 30)[0] - lookDelta(1, 0, 1 / 60)[0] * 2) < 1e-9, 'twice the time, twice the turn');
});
