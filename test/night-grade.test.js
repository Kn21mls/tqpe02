import assert from 'node:assert/strict';
import test from 'node:test';
import {AgXToneMapping, CustomToneMapping, ShaderChunk} from 'three';
import {createDarkSight, installNightGrade, useNightGrade} from '../night-grade.js';

test('the night look replaces the empty custom tone mapping of this Three.js version', () => {
  const renderer = {};
  installNightGrade(renderer);
  assert.equal(renderer.toneMapping, CustomToneMapping);
  assert.match(ShaderChunk.tonemapping_pars_fragment, /color = AgXToneMapping\(color\);/);
  const once = ShaderChunk.tonemapping_pars_fragment;
  installNightGrade(renderer);
  assert.equal(ShaderChunk.tonemapping_pars_fragment, once, 'installed once');
  assert.ok(once.indexOf('vec3 AgXToneMapping(') < once.indexOf('vec3 CustomToneMapping('), 'AgX is defined first');
  useNightGrade(renderer, false);
  assert.equal(renderer.toneMapping, AgXToneMapping);
});

test('eyes get used to a shut locker, the corridor dazzles for a moment after it', () => {
  const sight = createDarkSight(2.4), pass = (seconds, shut) => { let frames = 0; for (let t = 0; t < seconds; t += .05) if (sight.update(.05, shut)) frames++; return frames; };
  assert.equal(sight.exposure(), 1);
  assert.equal(pass(1, false), 0, 'nothing to redraw outside');
  pass(.05, true);
  assert.ok(sight.exposure() < .8, 'black at first');
  pass(2.2, true);
  assert.ok(Math.abs(sight.exposure() - .77 * 2.4) < 1e-9);
  assert.equal(pass(1, true), 0, 'and then a still picture');
  assert.equal(sight.exposure(false), .77, 'the daytime mode keeps its picture');
  pass(.05, false);
  assert.ok(sight.exposure() > 2);
  pass(.6, false);
  assert.equal(sight.exposure(), 1);
  for (let i = 0; i < 60; i++) assert.equal(sight.update(.05, true, false), false);
  assert.equal(sight.exposure(), .77, 'a desk stays as dark as it was');
});
