import assert from 'node:assert/strict';
import test from 'node:test';
import {planeFlightEnd} from '../paper-plane-flight.js';

test('late wall time alone does not cut off the measured slow-render glide', () => {
  assert.equal(planeFlightEnd(.6833,7242.5,.0217,6.5185),null);
  assert.equal(planeFlightEnd(1.249,12500,.02,6),null);
  assert.equal(planeFlightEnd(1.25,12500,.02,6),'paced-budget');
  assert.equal(planeFlightEnd(1.25,6400,.02,6),null);
});

test('ordinary solver stops are immediate and the hard wall watchdog is bounded', () => {
  assert.equal(planeFlightEnd(.05,100,.66,6),'impact');
  assert.equal(planeFlightEnd(.61,800,.01,.8),'stopped');
  assert.equal(planeFlightEnd(7-1e-10,6400,.01,2),'solver-budget');
  assert.equal(planeFlightEnd(.1,20_000,.01,6),'watchdog');
  assert.equal(planeFlightEnd(.1,20_000,.7,6),'impact');
});
