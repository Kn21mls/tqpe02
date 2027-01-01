import assert from 'node:assert/strict';
import test from 'node:test';
import {createLoadProgress} from '../load-progress.js';

test('measured download progress waits for bytes even after an unmeasured stage', t => {
  t.mock.timers.enable({apis: ['setInterval']});
  const seen = [], progress = createLoadProgress(value => seen.push(value));
  progress.stage('geometry');
  progress.stage('geometry', .25);
  const quarter = seen.at(-1);
  t.mock.timers.tick(30_000);
  assert.equal(seen.at(-1), quarter);
  progress.stage('geometry', .5);
  assert.ok(seen.at(-1) > quarter);
  progress.stop();
});

test('the loading number only grows and leaves the end to the first frame', t => {
  t.mock.timers.enable({apis: ['setInterval']});
  const seen = [], progress = createLoadProgress(value => seen.push(value));
  progress.stage('geometry', 0);
  progress.stage('geometry', 1);
  progress.stage('geometry', .2);
  progress.stage('decode');
  t.mock.timers.tick(30_000);
  progress.stage('physics');
  progress.stage('scene');
  progress.stage('frame');
  t.mock.timers.tick(60_000);
  assert.ok(seen.every((value, i) => !i || value >= seen[i - 1]));
  assert.ok(seen.at(-1) <= .99 && seen.at(-1) > .97);
  progress.stop();
  const {length} = seen;
  t.mock.timers.tick(5000);
  assert.equal(seen.length, length);
});
