import assert from 'node:assert/strict';
import test from 'node:test';
import {advancePlane, planeRun} from '../loading-plane.js';

test('passing a gate scores once, speeds up the run and narrows later gaps', () => {
  const run = planeRun();
  run.gates.push({x: 20, centre: 44, gap: 42});
  advancePlane(run, .01, () => .5);
  assert.equal(run.score, 1);
  advancePlane(run, .01, () => .5);
  assert.equal(run.score, 1);
  assert.ok(run.distance > 54 * .02);
  run.gates = [];
  advancePlane(run, .01, () => .5);
  assert.equal(run.gates[0].gap, 41);
});

test('colliding with a gate ends the run without adding a point', () => {
  const run = planeRun();
  run.y = 21;
  run.gates.push({x: 36, centre: 44, gap: 29});
  advancePlane(run, .02);
  assert.equal(run.lost, true);
  assert.equal(run.score, 0);
  assert.equal(planeRun().lost, false);
});
