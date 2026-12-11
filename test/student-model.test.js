import assert from 'node:assert/strict';
import test from 'node:test';
import {chooseClip, clipRate, emoteClips} from '../student-model.js';
import {emoteIds} from '../student.js';

test('the clip follows what the student is doing, in priority order', () => {
  assert.equal(chooseClip({}), 'idle');
  assert.equal(chooseClip({carry: true}), 'carry');
  assert.equal(chooseClip({speed: 1.4}), 'walk');
  assert.equal(chooseClip({speed: 4.3}), 'run');
  assert.equal(chooseClip({speed: 4.3, carry: true}), 'run', 'moving beats carrying');
  assert.equal(chooseClip({crouched: true}), 'crouch_idle');
  assert.equal(chooseClip({crouched: true, speed: 1}), 'crouch_walk');
  assert.equal(chooseClip({air: true, crouched: true, speed: 4}), 'jump');
  assert.equal(chooseClip({landing: true, speed: 4}), 'land');
  assert.equal(chooseClip({emote: 'wave', air: true}), 'wave', 'an emote overrides everything');
});

test('every emote the game offers has a clip, and the feet do not slide', () => {
  for (const id of emoteIds) assert.ok(emoteClips[id], id);
  assert.equal(clipRate('walk', 1.3), 1);
  assert.ok(clipRate('walk', 2.4) > 1.5 && clipRate('walk', 2.4) <= 2);
  assert.equal(clipRate('run', 20), 1.5, 'clamped');
  assert.equal(clipRate('idle', 3), 1);
});

test('a reach shows the reach clip unless the student is running or crouching', async () => {
  assert.equal(chooseClip({reach: true}), 'reach');
  assert.equal(chooseClip({reach: true, speed: 4}), 'run');
  assert.equal(chooseClip({reach: true, crouched: true}), 'crouch_idle');
});
