import assert from 'node:assert/strict';
import test from 'node:test';
import {cameraStagger} from '../camera-stagger.js';

test('reduced motion disables render-only stagger roll, dip, and monitor bob', () => {
  assert.deepEqual(cameraStagger(1.11, .8, {reducedMotion: true}), {roll: 0, y: 0});
  assert.deepEqual(cameraStagger(1.11, .8, {reducedMotion: true, monitorBob: .023}), {roll: 0, y: 0});
});

test('stagger preserves default roll and dip and the existing bob/flying precedence', () => {
  const time = 1.11, strength = .8;
  const roll = Math.sin((1.2 - time) * 22) * time * .16 * strength;
  const y = -time * .42 * strength;
  assert.deepEqual(cameraStagger(time, strength), {roll, y});
  assert.deepEqual(cameraStagger(time, strength, {monitorBob: 0}), {roll, y: 0});
  assert.deepEqual(cameraStagger(time, strength, {monitorBob: .023}), {roll, y: .023});
  assert.deepEqual(cameraStagger(time, strength, {flying: true, monitorBob: .023}), {roll, y: 0});
  assert.deepEqual(cameraStagger(0, strength), {roll: 0, y: 0});
});
