import assert from 'node:assert/strict';
import test from 'node:test';
import {Vector3} from 'three';
import {bypassHuntObstruction, freshHuntBranch} from '../hunt-search.js';

const point = (x, z) => ({position:new Vector3(x,0,z), links:[]});

test('dense detour candidates cap live collision probes and never infer an unreachable bypass', () => {
  const start = point(0, 0), rejoin = point(2, 0);
  start.links = Array.from({length:90}, (_, i) => point(1,i/100));
  let checks = 0;
  assert.deepEqual(bypassHuntObstruction(start, rejoin, () => (++checks, false)), []);
  assert.equal(checks, 56);
});

test('nearby search can cross inspected terrain to a new clue-side branch, with varied tie order', () => {
  const start = point(0, 0), fork = point(0, 1), west = point(-1, 1), east = point(1, 1);
  start.links = [fork];
  fork.links = [start,west,east];
  const inspected = new Set([start, fork]);
  assert.deepEqual(freshHuntBranch(start, start, 2, inspected, () => true, () => 0), [fork, west]);
  assert.deepEqual(freshHuntBranch(start, start, 2, inspected, () => true, () => 1), [fork, east]);
  assert.deepEqual(freshHuntBranch(start, start, 1.2, inspected, () => true, () => 0), []);
});
