import assert from 'node:assert/strict';
import test from 'node:test';
import {buildMapBoundsTrees} from '../map-load-queue.js';

test('map collision work yields between budgeted batches, not after final geometry', async () => {
  let time = 0;
  const events = [];
  const one = {id: 1}, two = {id: 2}, three = {id: 3};
  await buildMapBoundsTrees([one, two, one, three].map(geometry => ({geometry})), function() {
    this.boundsTree = {built: true};
    events.push(this.id);
    time += 10;
  }, {now: () => time, yieldFrame: async () => { events.push('frame'); time += 12; }});
  assert.deepEqual(events, [1, 'frame', 2, 'frame', 3]);
});

test('an empty or fully built collision mesh list does not wait for a frame', async () => {
  const opts = {now: () => 0, yieldFrame: () => assert.fail('unexpected frame')};
  const build = () => assert.fail('unexpected rebuild');
  await buildMapBoundsTrees([], build, opts);
  await buildMapBoundsTrees([{geometry: {boundsTree: {}}}], build, opts);
});
