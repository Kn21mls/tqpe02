import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fillStudentExhale, shouldPlayStudentExhale} from '../student-exertion-audio.js';

test('only an actual sprint exhaustion edge emits feedback, not a blocked or held sprint', () => {
  const moving = {sprint: true, studentOnFoot: true};
  assert.equal(shouldPlayStudentExhale(.1, 0, .065, moving), true);
  assert.equal(shouldPlayStudentExhale(0, 0, .065, moving), false);
  assert.equal(shouldPlayStudentExhale(.1, 0, .003, moving), false);
  assert.equal(shouldPlayStudentExhale(.3, .1, .065, moving), false);
  assert.equal(shouldPlayStudentExhale(0, 27, .065, moving), false);
  assert.equal(shouldPlayStudentExhale(.1, 0, .065, {...moving, sprint: false}), false);
  assert.equal(shouldPlayStudentExhale(.1, 0, .065, {...moving, studentOnFoot: false}), false);
});
test('unvoiced synthetic sample has silent ends and stays bounded and repeatable', () => {
  const samples = new Float32Array(24960);
  fillStudentExhale(samples);
  const duplicate = new Float32Array(samples.length);
  fillStudentExhale(duplicate);
  assert.deepEqual(duplicate, samples);
  assert.equal(Math.abs(samples[0]), 0);
  assert.equal(Math.abs(samples.at(-1)), 0);
  const peak = samples.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
  assert.ok(peak > .09 && peak < .5);
});
