import test from 'node:test';
import assert from 'node:assert/strict';
import {itemPointerRelease, itemPointerTime, throwHoldMs} from '../item-input-timing.js';

test('queued trusted touch retains the bottle throw charge even when handlers arrive together', () => {
  // Physical input 152 ms apart; observed callbacks 0.7 ms apart under a slow frame.
  const down = itemPointerTime(29132, 35182.5);
  const release = itemPointerRelease(down, 29284, 35183.2);
  assert.equal((release.releasedAt - down) / 800, .19);
});

test('desktop click vs hold uses native input duration, not render latency or order', () => {
  const down = itemPointerTime(100, 420);
  assert.equal(itemPointerRelease(down, 155, 470).quick, true);
  assert.equal(itemPointerRelease(down, 100 + throwHoldMs, 470).quick, false);
  assert.equal(itemPointerRelease(down, 99, 470).releasedAt, 100);
});

test('never use zero, future, non-finite or legacy epoch stamps as a monotonic input time', () => {
  for (const stamp of [undefined, NaN, Infinity, -1, 0, 301, 1796995908010]) {
    assert.equal(itemPointerTime(stamp, 300), 300);
  }
  assert.equal(itemPointerTime(300, 300), 300);
});
