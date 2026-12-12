import assert from 'node:assert/strict';
import test from 'node:test';
import {newHuntSparks} from '../hunt-spark-audio.js';

test('Hunt audio cues use live authority echo without duplicating a snapshot or replaying old rounds', () => {
  const snapshot = (round, sparks, phase = 'round') => ({round, sparks, phase});
  const reconnect = snapshot(3, [2]);
  assert.deepEqual(newHuntSparks(reconnect, null), []);
  assert.deepEqual(newHuntSparks(reconnect, snapshot(2, [], 'round')), []);
  assert.deepEqual(newHuntSparks(reconnect, snapshot(3, [], 'prep')), []);
  assert.deepEqual(newHuntSparks(reconnect, reconnect), []);
  assert.deepEqual(newHuntSparks(reconnect, snapshot(3, [])), [2]);
  const fresh = snapshot(3, [2, 2, 2, 0]);
  assert.deepEqual(newHuntSparks(fresh, reconnect), [2, 0]);
  assert.deepEqual(newHuntSparks(snapshot(3, [2, 0]), fresh), []);
});
