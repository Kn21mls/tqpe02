import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createOperatorsReviewClock} from '../operators-review-clock.js';

test('clients buffer a short tape and start from the same shared playhead', () => {
  const a = createOperatorsReviewClock(), b = createOperatorsReviewClock();
  const view = {clip:1, at:5000, by:'a', delay:900};
  assert.equal(a.observe(view, 5050, 0), true);
  assert.equal(b.observe(view, 5350, 100), true);
  assert.equal(a.position(120), null);
  assert.equal(b.position(300), null);
  assert.equal(a.position(850), 0);
  assert.equal(b.position(650), 0);
  assert.equal(a.position(975), 125);
  assert.equal(b.position(775), 125);
});

test('late duplicate snapshots cannot rewind playback; replay of the same clip resets it', () => {
  const clock = createOperatorsReviewClock();
  const view = {clip:1, at:5000, by:'a', delay:900, offset:350};
  clock.observe(view, 5500, 10);
  assert.equal(clock.position(610), 550);
  assert.equal(clock.observe(view, 6000, 610), false);
  assert.equal(clock.position(610), 550);
  assert.equal(clock.observe({...view, at:6100}, 6150, 700), true);
  assert.equal(clock.position(700), null);
  assert.equal(clock.position(1550), 350);
});

test('supports untimed legacy review and clears the clock when exiting a round', () => {
  const clock = createOperatorsReviewClock();
  clock.observe({clip:1, at:5000, by:'b'}, 5400, 300);
  assert.equal(clock.position(350), 450);
  clock.clear();
  assert.equal(clock.position(500), null);
});
