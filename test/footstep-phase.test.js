import assert from 'node:assert/strict';
import test from 'node:test';
import {createFootstepClock, pupilStepMarkers} from '../footstep-phase.js';

function action(name, time, weight = 1) {
  return {time, weight, getClip: () => ({name, duration: 1}), getEffectiveWeight() { return this.weight; }};
}

test('walk contacts fire once, including the next cycle, not on a repeated mixer sample', () => {
  const clock = createFootstepClock();
  const clip = action('walk', .37);
  const advance = phase => { clip.time = phase; return clock.update(.025, .06, clip, .68); };
  assert.equal(advance(.37), false);
  assert.equal(advance(.39), true);
  assert.equal(advance(.39), false);
  for (const phase of [.47, .57, .69, .81]) assert.equal(advance(phase), false);
  assert.equal(advance(.89), true);
  for (const phase of [.96, .02, .14, .25, .36]) assert.equal(advance(phase), false);
  assert.equal(advance(.39), true);
});

test('clips do not emit stale or inaudible contacts at transitions, pauses, or wall stops', () => {
  const clock = createFootstepClock();
  const walk = action('walk', .37, .48);
  const run = action('run', .40);
  assert.equal(clock.update(.016, .04, walk, .68), false);
  walk.time = .40;
  assert.equal(clock.update(.016, .04, walk, .68), false, 'during low-weight fade');
  assert.equal(clock.update(.016, .07, run, .88), false, 'clip switch');
  run.time = .88;
  assert.equal(clock.update(.016, .07, run, .88), false, 'large time discontinuity');
  run.time = .91;
  assert.equal(clock.update(.016, 0, run, .88), false, 'blocked by a wall');
  clock.reset();
  assert.equal(clock.update(.016, .07, run, .88), false);
});

test('uncalibrated crouch, warden and procedural paths keep the old travel fallback', () => {
  const clock = createFootstepClock();
  const crouch = action('crouch_walk', .01);
  for (const alt of ['crouch_walk', 'grip_crouch_walk', 'idle', 'toString']) assert.equal(pupilStepMarkers(alt), null);
  for (let i = 0; i < 33; i++) assert.equal(clock.update(.016, .02, crouch, .68), false);
  assert.equal(clock.update(.016, .021, crouch, .68), true);
  clock.reset();
  for (let i = 0; i < 16; i++) assert.equal(clock.update(.016, .056, null, .93), false);
  assert.equal(clock.update(.016, .056, null, .93), true);
});
