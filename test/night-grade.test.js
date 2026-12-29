import assert from 'node:assert/strict';
import test from 'node:test';
import {AgXToneMapping, CustomToneMapping, ShaderChunk} from 'three';
import {installNightGrade, useNightGrade} from '../night-grade.js';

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
