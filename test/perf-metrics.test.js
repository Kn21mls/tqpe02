import assert from 'node:assert/strict';
import {test} from 'node:test';
import {gpuTimer, sampleWindow} from '../perf-metrics.js';

test('metrics retain newest finite samples, exact frame thresholds, and reset', () => {
  const window = sampleWindow(4);
  assert.equal(window.summary(), null);
  for (const ms of [27, 10, 33.34, 51, 101, NaN, -1]) window.push(ms);
  const stats = window.summary();
  assert.equal(stats.n, 4);
  assert.equal(stats.p50, 33.34);
  assert.equal(stats.p95, 101);
  assert.equal(stats.p99, 101);
  assert.equal(stats.over33, 2);
  assert.equal(stats.over50, 2);
  assert.equal(stats.over100, 1);
  window.clear();
  assert.equal(window.summary(), null);
  window.push(16);
  assert.equal(window.summary().mean, 16);
});

test('GPU timer reports only available samples, discards disjoint samples and bounds queries', () => {
  let available = false, disjoint = false, begun = 0, deleted = 0, resultReads = 0;
  const gl = {
    QUERY_RESULT: 1, QUERY_RESULT_AVAILABLE: 2,
    getExtension() { return {GPU_DISJOINT_EXT: 3, TIME_ELAPSED_EXT: 4}; },
    getParameter() { return disjoint; },
    createQuery() { return {}; },
    beginQuery() { begun++; }, endQuery() {},
    deleteQuery() { deleted++; },
    getQueryParameter(_, key) {
      if (key === this.QUERY_RESULT_AVAILABLE) return available;
      resultReads++;
      return 1250000;
    },
  };
  const observed = [];
  const timer = gpuTimer(gl, ms => observed.push(ms));
  for (let i = 0; i < 5; i++) { timer.begin(); timer.end(); timer.poll(); }
  assert.equal(begun, 3);
  assert.equal(resultReads, 0);
  available = true;
  timer.poll();
  assert.deepEqual(observed, [1.25]);
  disjoint = true;
  timer.poll();
  assert.equal(deleted, 3);
  assert.equal(gpuTimer({getExtension: () => null}, () => {}), null);
});
