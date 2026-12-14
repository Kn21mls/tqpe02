import test from 'node:test';
import assert from 'node:assert/strict';
import {splitFoley} from '../school-foley.js';

function fixture(rate) {
  const span = Math.round(rate * .72);
  const data = new Float32Array(32 * span);
  for (let i = 0; i < span; ++i) {
    const t = 2 * Math.PI * i / rate;
    data[22 * span + i] = .3 * Math.sin(460 * t);
    data[23 * span + i] = .6 * Math.sin(660 * t);
    data[24 * span + i] = .4 * Math.sin(85 * t);
    data[25 * span + i] = .5 * Math.sin(94 * t);
  }
  const created = [];
  const context = {createBuffer(channels, length, sampleRate) {
    assert.equal(channels, 1);
    const samples = new Float32Array(length);
    const clip = {length, sampleRate, getChannelData: () => samples};
    created.push(clip);
    return clip;
  }};
  const pick = splitFoley(context, {getChannelData: () => data, sampleRate: rate}, () => 0);
  return {pick, created, slot: index => data.subarray(index * span, (index + 1) * span)};
}

test('body contacts lazily cache just two variants without consuming throws or other impacts', () => {
  const {pick, created} = fixture(44100);
  assert.equal(created.length, 32);
  const a = pick('body');
  assert.equal(created.length, 33);
  assert.equal(pick('thump'), created[24]);
  assert.equal(pick('sleeve'), created[22]);
  const b = pick('body');
  assert.notEqual(a, b);
  assert.equal(pick('sleeve'), created[23]);
  assert.equal(pick('thump'), created[25]);
  assert.equal(pick('body'), a);
  assert.equal(pick('body'), b);
  assert.equal(created.length, 34);
});

test('each local fall adds only a soft 48 ms sleeve contact, leaving all four shared slots intact', () => {
  for (const rate of [24000, 44100, 48000, 96000]) {
    const {pick, created, slot} = fixture(rate);
    const offset = Math.round(rate * .034), length = Math.round(rate * .048);
    for (let i = 0; i < 2; ++i) {
      const mixed = pick('body').getChannelData(0);
      const hit = slot(24 + i);
      assert.equal(mixed.length, hit.length);
      assert.deepEqual(mixed.subarray(0, offset + 1), hit.subarray(0, offset + 1));
      assert.deepEqual(mixed.subarray(offset + length - 1), hit.subarray(offset + length - 1));
      let power = 0, peak = 0;
      for (let j = offset; j < offset + length; ++j) {
        const delta = mixed[j] - hit[j];
        power += delta * delta;
        peak = Math.max(peak, Math.abs(delta));
      }
      assert.ok(peak > .01 && peak <= .165001);
      assert.ok(Math.sqrt(power / length) <= .024001);
    }
    for (const i of [22, 23, 24, 25]) assert.deepEqual(created[i].getChannelData(0), slot(i));
  }
});
