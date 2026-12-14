import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createFurnitureAudioCues, fillFurnitureSample} from '../furniture-audio.js';
import {groundContactMaterial, groundStepSurface} from '../school-audio.js';

const sample = {world: [1, 5, 6], speed: 0, effort: 1, mass: 40, surface: 'hard'};

test('stationary effort produces no scrape; real motion cues are bounded and spatial', () => {
  const state = createFurnitureAudioCues(), sounds = [];
  const step = (now, patch) => state.update('sofa', now, {...sample, ...patch}, cue => sounds.push(cue));
  for (let i = 0; i < 100; i++) step(i * 16, {});
  assert.equal(sounds.length, 0);
  step(1700, {speed: .30, blocked: true});
  assert.deepEqual(sounds.map(cue => cue.kind), ['start', 'scrape']);
  assert.deepEqual(sounds[1].point, {x: 1, y: 5, z: 6});
  assert.equal(sounds[1].source, undefined, 'mechanical resistance is not acoustic geometry');
  for (let i = 1; i <= 10; i++) step(1700 + i * 16, {speed: .30});
  assert.equal(sounds.length, 2);
  step(1970, {});
  for (let i = 1; i <= 25; i++) step(1970 + i * 16, {});
  assert.deepEqual(sounds.map(cue => cue.kind), ['start', 'scrape', 'stop']);
});

test('mass and floor change scrape timbre/gain, impulses trigger debounced impacts', () => {
  const state = createFurnitureAudioCues(), sounds = [];
  const step = (id, t, details) => state.update(id, t, details, cue => sounds.push(cue));
  step('light', 0, {...sample, mass: 25, speed: .3, surface: 'soft'});
  step('heavy', 0, {...sample, mass: 60, speed: .3, surface: 'wood'});
  const [soft, wood] = sounds.filter(cue => cue.kind === 'scrape');
  assert.ok(soft.cutoff < wood.cutoff);
  assert.ok(soft.volume < wood.volume);
  for (let t = 0; t < 100; t += 16) step('hit', t, {...sample, impact: .8});
  assert.equal(sounds.filter(cue => cue.kind === 'impact').length, 1);
  step('hit', 105, null);
  step('hit', 110, {...sample, impact: .8});
  assert.equal(sounds.filter(cue => cue.kind === 'impact').length, 2);
  step('bad', 0, {...sample, world: [NaN, 0, 0], speed: 1, impact: 1});
  assert.equal(sounds.length, 6);
});

test('procedural buffers are quiet at attack, deterministic, and nonzero', () => {
  for (const kind of ['start', 'scrape', 'stop', 'impact']) {
    const a = new Float32Array(2000), b = a.slice();
    fillFurnitureSample(a, 16000, kind);
    fillFurnitureSample(b, 16000, kind);
    assert.equal(Math.abs(a[0]), 0);
    assert.ok(a.some(value => Math.abs(value) >= .05));
    assert.ok(a.every(value => Number.isFinite(value) && Math.abs(value) < 1));
    assert.deepEqual(a, b);
  }
});

test('verified map surface names distinguish granite, maple, sports and soft, with fallback', () => {
  assert.equal(groundStepSurface('granite'),'hard');
  assert.equal(groundStepSurface('hall_maple'),'wood');
  assert.equal(groundStepSurface('V15 • спортивное покрытие'),'sport');
  assert.equal(groundStepSurface('V15 • синяя разметка'),'sport');
  assert.equal(groundStepSurface('court_white'),'sport');
  const grouped = {object: {material: [{name:'granite'}, {name:'hall_maple'}]}, face: {materialIndex: 1}};
  assert.equal(groundStepSurface(groundContactMaterial(grouped)), 'wood');
  assert.equal(groundStepSurface('77 · Антрацитовый ворс'),'soft');
  assert.equal(groundStepSurface('77 · label candidate'),'hard');
  assert.equal(groundStepSurface(undefined),'hard');
  assert.equal(groundStepSurface('hall_maple',true),'monitor');
});

test('an obstructed grip creaks once per effort without a sliding sound', () => {
  const state = createFurnitureAudioCues(), sounds = [];
  const update = (at,blocked) => state.update('desk', at, {...sample,blocked}, s=>sounds.push(s.kind));
  for(let i=0;i<60;i++) update(i*20,true);
  update(1300,false);
  update(1400,true);
  assert.deepEqual(sounds,['strain','strain']);
});
