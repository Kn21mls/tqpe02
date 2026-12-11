import test from 'node:test';
import assert from 'node:assert/strict';
import {localGroundOptIn,localGroundRoom} from '../local-ground-audio.js';

test('solo shoe reflections require exact loopback and explicit user opt-in', () => {
  for (const host of ['localhost','127.0.0.1','[::1]']) {
    assert.equal(localGroundOptIn(host,''),false);
    assert.equal(localGroundOptIn(host,'?localFootstepSpace=0'),false);
    assert.equal(localGroundOptIn(host,'?other=1&localFootstepSpace=1'),true);
  }
  for (const untrusted of ['localhost.example','192.168.1.10','nisfiles.vercel.app']) {
    assert.equal(localGroundOptIn(untrusted,'?localFootstepSpace=1'),false);
  }
});

test('open cardinal geometry skips diagonal work; a diagonal passage remains open', () => {
  assert.equal(localGroundRoom([1,1,0,1],() => assert.fail('unnecessary diagonals')),false);
  assert.equal(localGroundRoom([1,1,1,1],()=>[1,0,1,0]),false);
  assert.equal(localGroundRoom([1,1,1,1],()=>[1,1,1,1]),true);
});
