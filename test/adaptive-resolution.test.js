import assert from 'node:assert/strict';
import test from 'node:test';
import {createAdaptiveResolution, createScaleController} from '../adaptive-resolution.js';
import {renderQuality} from '../render-quality.js';

test('adaptive scale has bounded steps, asymmetric hysteresis, and a cooldown', () => {
  let now = 0;
  const scale = createScaleController();
  const push = (gpu, raf = 16, count = 24) => {
    for (let i = 0; i < count; i++) scale.sample(gpu, raf, now += 40);
  };
  assert.equal(renderQuality('adaptive').scale, .65);
  assert.equal(renderQuality('adaptive').direct, false);
  push(22);
  assert.equal(scale.scale, .55);
  push(22);
  assert.equal(scale.scale, .55, 'cannot change again inside the cooldown');
  push(22, 16, 100);
  assert.equal(scale.scale, .45, 'bounded at bottom');
  push(12, 16, 100);
  assert.equal(scale.scale, .45, 'moderate GPU load remains stable');
  push(6, 70, 100);
  assert.equal(scale.scale, .45, 'slow callbacks veto a raise');
  scale.clear(); // Start a fresh window after the previous slow-motion segment.
  push(6);
  assert.equal(scale.scale, .45, 'one fast window is insufficient');
  push(6);
  assert.equal(scale.scale, .55);
  push(6, 16, 400);
  assert.equal(scale.scale, .85, 'bounded at top');
});

test('lack of GPU timing is safe and CPU-slow frames alone do not decrease the scale', () => {
  const noTimer = createAdaptiveResolution({getExtension: () => null, isContextLost: () => false});
  for (let i = 0; i < 300; i++) noTimer.begin(90, i * 90);
  assert.equal(noTimer.available, false);
  assert.equal(noTimer.scale, .65);
  const scale = createScaleController();
  for (let i = 0; i < 300; i++) scale.sample(6, 90, i * 90);
  assert.equal(scale.scale, .65);
});

test('async timing does not end an external query and drops disjoint samples', () => {
  let active = {}, disjoint = false, id = 0, ends = 0;
  const deleted = [], samples = [];
  const ext = {TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2};
  const gl = {
    CURRENT_QUERY: 3, QUERY_RESULT_AVAILABLE: 4, QUERY_RESULT: 5,
    getExtension: () => ext, isContextLost: () => false, getParameter: () => disjoint,
    getQuery: () => active, createQuery: () => ({id: ++id}),
    beginQuery: (_type, q) => { assert.equal(active, null); active = q; },
    endQuery: () => { ends++; active = null; },
    deleteQuery: query => deleted.push(query.id),
    getQueryParameter: (_query, type) => type === 4 ? true : 12_000_000,
  };
  const controller = createAdaptiveResolution(gl, ms => samples.push(ms));
  controller.begin(16, 0);
  controller.end();
  assert.equal(ends, 0, 'external query was not ended');
  active = null;
  controller.begin(16, 40);
  controller.end();
  disjoint = true;
  controller.begin(16, 80);
  assert.deepEqual(deleted, [1]);
  assert.deepEqual(samples, []);
  disjoint = false;
  controller.begin(16, 120);
  controller.end();
  controller.begin(16, 160);
  controller.end();
  assert.deepEqual(samples, [12]);
  controller.clear();
  assert.deepEqual(deleted, [1, 2, 3]);
});
