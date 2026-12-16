import {test} from 'node:test';
import assert from 'node:assert/strict';
import {performanceResourceType, sharePerformanceSnapshot} from '../perf-share.js';

test('shareable report preserves frame evidence but omits pose, request paths, and exact user agent', () => {
  const player = {x: 1, y: 2, z: 3};
  const stall = {kind: 'raf-gap', ms: 75, player};
  const snapshot = {
    player, browser: 'Identifier-By-Device Chromium/123', clock: '2030-05-03T08:07:06.293Z',
    rafMs: {p95: 16, p99: 28}, stalls: {counts: {'raf-gap': 1}, worst: {'raf-gap': stall}, recent: [stall]},
    resourceTiming: [{path: '/private-token/asset.GLB.part0', ms: 3, transferBytes: 40}, {path: '/asset.glb', ms: 5, transferBytes: 80}],
  };
  const report = sharePerformanceSnapshot(snapshot);
  assert.equal(report.browserEngine, 'chromium');
  assert.deepEqual(report.rafMs, {p95: 16, p99: 28});
  assert.deepEqual(report.stalls.recent, [{kind: 'raf-gap', ms: 75}]);
  assert.deepEqual(report.stalls.worst['raf-gap'], report.stalls.recent[0]);
  assert.deepEqual(report.resourcesByType.glb, {count: 2, ms: 8, transferBytes: 120, encodedBytes: 0, decodedBytes: 0});
  assert.doesNotMatch(JSON.stringify(report), /private-token|Identifier-By-Device|2030-05-03|"player"/);
  assert.deepEqual(stall.player, player);
});


test('RC07 transfer parts use their original content type', () => {
  assert.equal(performanceResourceType('/maps/core.GLB.part1'), 'glb');
  assert.equal(performanceResourceType('/maps/solo.wasm.part10'), 'wasm');
  assert.equal(performanceResourceType('/maps/image.jpg.part2'), 'jpg');
  assert.equal(performanceResourceType('/arbitrary.part1'), 'other');
  assert.equal(performanceResourceType('/maps/core.glb.partX'), 'other');
});
