import test from 'node:test';
import assert from 'node:assert/strict';
import {createTennisVolley} from '../tennis-volley.js';
import {createWallTennis} from '../wall-tennis.js';
import {fillTennisCatch, observeTennisCatch, tennisCatchSeconds} from '../tennis-catch-audio.js';

test('tennis cue is an unpitched short hand contact with two bounded deterministic variants', () => {
  const variants = [0, 1].map(variant => {
    const rate = 48000;
    const data = new Float32Array(Math.ceil(rate * tennisCatchSeconds));
    fillTennisCatch(data, rate, variant);
    const same = new Float32Array(data.length);
    fillTennisCatch(same, rate, variant);
    assert.deepEqual(data, same);
    assert.equal(data[0], 0);
    assert.ok(Math.abs(data.at(-1)) < .0001);
    const peak = Math.max(...data.map(Math.abs));
    assert.ok(peak >= .15 && peak < .24);
    const energy = (lo, hi) => data.slice(Math.floor(lo*rate), Math.floor(hi*rate)).reduce((sum, x) => sum + x*x, 0);
    assert.ok(energy(0,.02) > 2 * energy(.02,.06), 'contact leads the secondary felt brush');
    assert.ok(energy(.02,.06) > 8 * energy(.09,.115), 'no long tone or tail');
    return data;
  });
  assert.notDeepEqual(variants[0], variants[1]);
});

test('only an accepted clean hand catch in active tennis practice emits the contact', () => {
  const saved = {getItem: () => '5581', setItem: () => {}};
  const drill = createTennisVolley({storage:() => saved, now:() => 0});
  let heard = 0;
  const heardOne = () => heard++;
  const tennis = createWallTennis(undefined, event => observeTennisCatch(drill, event, heardOne));
  const wallThrow = () => { tennis.launch(); tennis.impact('wall'); };
  tennis.select();
  wallThrow();
  tennis.retrieve();
  assert.equal(heard, 0, 'ordinary rally is not this drill');
  assert.equal(drill.record().bestMs, 5581, 'restoring a record does not play audio');
  assert.equal(heard, 0);
  tennis.launch();
  drill.start(); // no stale launch credit
  tennis.impact('wall');
  tennis.retrieve();
  assert.equal(heard, 0);
  wallThrow();
  assert.equal(heard, 0, 'wall effect is not a palm catch');
  tennis.retrieve();
  assert.equal(heard, 1);
  tennis.retrieve();
  assert.equal(heard, 1, 'same catch cannot be replayed');
  wallThrow();
  tennis.noteFloor();
  tennis.retrieve();
  assert.equal(heard, 1, 'floor support and the resulting HUD reset stay quiet');
  wallThrow();
  tennis.tick(8);
  tennis.retrieve();
  assert.equal(heard, 1, 'miss stays quiet');
  wallThrow();
  drill.setActive(false);
  tennis.retrieve();
  assert.equal(heard, 1, 'not active while paused or hidden');
  drill.cancel();
  drill.setActive(true);
  wallThrow();
  tennis.retrieve();
  assert.equal(heard, 1, 'cancelled practice stays quiet');
});
