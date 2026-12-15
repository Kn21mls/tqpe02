import assert from 'node:assert/strict';
import test from 'node:test';
import {createBodyGraph} from '../body-graph.js';

const still = {grounded: true, wasGrounded: true, crouched: false, running: false, carrying: false};
const run = (graph, input, seconds, dt = 1 / 60) => { for (let t = 0; t < seconds; t += dt) graph.update(dt, input); };

test('weights start at rest and settle at their targets', () => {
  const graph = createBodyGraph();
  run(graph, {...still, crouched: true}, 1);
  assert.equal(graph.weights.crouch, 1);
  assert.equal(graph.weights.air, 0);
  run(graph, {...still, running: true, carrying: true}, 1);
  assert.equal(graph.weights.crouch, 0);
  assert.equal(graph.weights.run, 1);
  assert.equal(graph.weights.carry, 1);
});

test('leaving the ground raises the air weight and a landing gives a short impact that fades', () => {
  const graph = createBodyGraph();
  run(graph, {...still, grounded: false, wasGrounded: false}, .6);
  assert.equal(graph.weights.air, 1);
  graph.update(1 / 60, {...still, grounded: true, wasGrounded: false});
  let peak = 0;
  for (let i = 0; i < 30; i++) { graph.update(1 / 60, still); peak = Math.max(peak, graph.weights.land); }
  assert.ok(peak > .5, 'the landing is visible: ' + peak);
  run(graph, still, 1);
  assert.equal(graph.weights.land, 0);
  assert.equal(graph.weights.air, 0);
});

test('a reach lasts a third of a second and then lets go; running mid-air does not count as a run', () => {
  const graph = createBodyGraph();
  graph.reach();
  graph.update(.1, still);
  assert.ok(graph.weights.reach > .5);
  run(graph, still, .6);
  assert.equal(graph.weights.reach, 0);
  run(graph, {...still, grounded: false, wasGrounded: false, running: true}, .6);
  assert.equal(graph.weights.run, 0);
});

test('leaving cover retires a deferred reach without disturbing other weights or the next interaction', () => {
  const graph = createBodyGraph();
  graph.reach();
  graph.update(.08, {...still, carrying: true});
  const carry = graph.weights.carry;
  assert.ok(carry > 0 && graph.weights.reach > 0);
  graph.reach();
  graph.cancelReach();
  assert.equal(graph.weights.reach, 0);
  assert.equal(graph.weights.carry, carry);
  graph.update(1 / 60, still);
  assert.equal(graph.weights.reach, 0);
  graph.reach();
  graph.update(.08, still);
  assert.ok(graph.weights.reach > .5);
});
