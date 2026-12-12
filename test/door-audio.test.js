import assert from 'node:assert/strict';
import test from 'node:test';
import {doorSoundSeconds, fillDoorSound} from '../door-audio.js';

test('opening has an immediate latch and audible hinge tail; closing finishes in a low thud', () => {
  for (const rate of [44100, 48000]) {
    const make = open => {
      const wave = new Float32Array(Math.floor(rate * doorSoundSeconds));
      fillDoorSound(wave, rate, open);
      return wave;
    };
    const open = make(true), shut = make(false);
    const peak = wave => wave.reduce((max, n) => Math.max(max, Math.abs(n)), 0);
    const rms = (wave, from, to) => {
      const window = wave.subarray(Math.round(from * rate), Math.round(to * rate));
      return Math.sqrt(window.reduce((sum, sample) => sum + sample ** 2, 0) / window.length);
    };
    assert.deepEqual(open, make(true), 'non-random cached source');
    assert.ok(peak(open) < .6 && peak(shut) < .65, 'transients do not exceed the old sample limit');
    assert.ok(rms(open, 0, .02) > 5 * rms(shut, 0, .02), 'opening latch comes first');
    assert.ok(rms(open, .065, .115) > 2 * rms(shut, .065, .115), 'opening retains the hinge sound');
    assert.ok(rms(shut, .125, .150) > 2 * rms(shut, .06, .085), 'closing has a discrete ending thud');
    for (const wave of [open, shut]) assert.ok(rms(wave, .23, .24) < .004, 'quiet tail avoids audible discontinuity');
  }
});
