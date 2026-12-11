import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {perfRouteCoverage, createPerfRoute, perfRouteLength} from '../perf-route.js';
import {stallJournal} from '../perf-metrics.js';

const {spawns} = JSON.parse(readFileSync(new URL('../dist/school-map.json', import.meta.url)));
test('fixed camera sweep visits the six authored viewpoints at exact times', () => {
  const route = createPerfRoute(spawns);
  assert.equal(perfRouteLength, 24000);
  assert.equal(route(-1), null);
  assert.equal(route(NaN), null);
  assert.equal(route(24000), null);
  for (let i = 0; i < 6; i++) {
    const center = route(i * 4000 + 2000);
    const spawn = spawns.find(item => item.id === center.id);
    assert.deepEqual(center.position, spawn.position);
    const {yaw, pitch} = center;
    const forward = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
    for (let axis = 0; axis < 3; axis++) assert.ok(Math.abs(forward[axis] - spawn.direction[axis]) < 0.00001);
    assert.ok(route(i * 4000).yaw < yaw);
    assert.ok(route(i * 4000 + 3999).yaw > yaw);
  }
  assert.equal(createPerfRoute(spawns.slice(1)), null);
});
test('long-frame journal bounds recent records but retains counts and category maxima', () => {
  const journal = stallJournal(2);
  journal.add({kind: 'raf-gap', ms: 354});
  journal.add({kind: 'render-submit', ms: 326});
  journal.add({kind: 'raf-gap', ms: 51});
  assert.deepEqual(journal.snapshot(), {
    counts: {'raf-gap': 2, 'render-submit': 1},
    worst: {'raf-gap': {kind: 'raf-gap', ms: 354}, 'render-submit': {kind: 'render-submit', ms: 326}},
    recent: [{kind: 'render-submit', ms: 326}, {kind: 'raf-gap', ms: 51}],
  });
  journal.clear();
  assert.deepEqual(journal.snapshot(), {counts: {}, worst: {}, recent: []});
});

test('a timer-finished route is incomplete if a stalled renderer skipped any view', () => {
  const views = ['atrium', 'glass-gallery', 'lounge', 'physics-room', 'information-centre', 'ground-floor'];
  assert.deepEqual(perfRouteCoverage(new Set(views)), {completeCoverage: true, missingViewIds: []});
  assert.deepEqual(perfRouteCoverage(new Set(views.filter(id => id !== 'glass-gallery'))), {
    completeCoverage: false, missingViewIds: ['glass-gallery'],
  });
});
