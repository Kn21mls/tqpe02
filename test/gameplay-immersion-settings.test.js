import test from 'node:test';
import assert from 'node:assert/strict';
import {gameTapeForSession, readGameTape, readStrideIntensity} from '../gameplay-immersion-settings.js';
test('presentation is opt-in for Solo Free Play only and respects comfort settings', () => {
  const p = {effects: true, 'gameplay-tape': 'lite', quality: 'medium'};
  assert.equal(readGameTape(true), 'off');
  assert.equal(gameTapeForSession({effects: true}, 'solo'), 'off');
  assert.equal(gameTapeForSession(p, 'solo'), 'lite');
  for (const mode of [undefined, 'hunt', 'multiplayer']) assert.equal(gameTapeForSession(p, mode), 'off');
  assert.equal(gameTapeForSession({...p, quality: 'potato'}, 'solo'), 'off');
  assert.equal(gameTapeForSession({...p, 'hud-reduced-motion': true}, 'solo'), 'off');
});
test('camera motion setting preserves default and permits no sway', () => {
  assert.deepEqual([undefined, '65', null, NaN, -1, 0, 45, 150].map(readStrideIntensity),[65,65,65,65,0,0,45,100]);
});
