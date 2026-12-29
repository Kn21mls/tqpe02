import {Group, Mesh, MeshStandardMaterial, PerspectiveCamera, SRGBColorSpace, Texture} from 'three';
import assert from 'node:assert/strict';
import test from 'node:test';
import {nightExposure} from '../night-grade.js';
import {createNightOutput} from '../night-output.js';
import {sharpenFinishes} from '../rc07.js';
import {initialRenderQuality, renderQuality} from '../render-quality.js';

function fixture(onPassTiming, rc07) {
  const scene = {}, view = new PerspectiveCamera(72,1,.1,350), calls = [];
  const renderer = {
    toneMappingExposure: .8,
    extensions: {has: key => key === 'EXT_color_buffer_float'},
    capabilities: {maxSamples: 4},
    getDrawingBufferSize: size => size.set(576, 324),
    setRenderTarget(target) { this.target = target; },
    render(scene, view) { calls.push({scene, view, target: this.target, tone: this.toneMappingExposure}); },
  };
  return {scene, view, calls, renderer, output: createNightOutput(renderer, onPassTiming, rc07)};
}

test('Potato is opt-in and cuts sized buffers without changing the other presets', () => {
  assert.deepEqual(['potato','low','medium','high'].map(q => renderQuality(q).scale), [.45,.65,1,1.5]);
  assert.equal(renderQuality('unknown'), renderQuality('medium'));
  const pixels = q => Math.floor(1280 * renderQuality(q).scale) * Math.floor(720 * renderQuality(q).scale);
  assert.equal(pixels('low'), 389_376);
  assert.equal(pixels('potato'), 186_624);
  assert.equal(renderQuality('potato').samples, 0);
});

test('Potato renders the same scene and camera directly, preserving cover exposure', () => {
  const {scene, view, calls, renderer, output} = fixture();
  output.configure('potato', true);
  renderer.getDrawingBufferSize = () => assert.fail('direct mode must not allocate the HDR target');
  output.render(scene, view, .77);
  assert.deepEqual(calls, [{scene, view, target: null, tone: .8 * (.77 * nightExposure)}]);
  assert.equal(renderer.toneMappingExposure, .8);
  // School Chaos keeps its daylight, and the player's own brightness counts everywhere.
  output.render(scene, view, 1, false);
  assert.equal(calls.at(-1).tone, .8);
  output.configure('potato', true, true, 1.5);
  output.render(scene, view, 1, false);
  assert.equal(calls.at(-1).tone, .8 * 1.5);
  renderer.render = () => { throw new Error('renderer lost'); };
  assert.throws(() => output.render(scene, view, .77), /renderer lost/);
  assert.equal(renderer.toneMappingExposure, .8);
});

test('switching presets releases the unused target; weak presets and Medium without film stay direct', () => {
  const {scene, view, calls, output} = fixture();
  output.configure('high');
  output.render(scene, view);
  const target = calls[0].target;
  assert.equal(target.samples, 2);
  assert.equal(target.depthTexture,null);
  let disposals = 0;
  target.addEventListener('dispose', () => disposals++);
  output.configure('potato');
  output.configure('potato');
  assert.equal(disposals, 1);
  calls.length = 0;
  for (const quality of ['low','adaptive','medium']) {
    output.configure(quality, undefined, false);
    output.render(scene, view, .77);
    assert.equal(calls.at(-1).target,null);
  }
  assert.equal(calls.length, 3);
});
test('optional pass diagnostics isolate target preparation, scene submit and fullscreen submit', () => {
  const timings = [];
  const {scene, view, calls, renderer, output} = fixture(data => timings.push(data));
  output.configure('high');
  output.render(scene, view);
  output.configure('potato');
  output.render(scene, view, .77);
  assert.equal(calls.length, 3);
  assert.equal(timings.length, 2);
  for (const timing of timings) {
    assert.deepEqual(Object.keys(timing), ['prepareMs', 'sceneMs', 'compositeMs']);
    assert.ok(Object.values(timing).every(value => Number.isFinite(value) && value >= 0));
  }
  assert.equal(timings[1].compositeMs, 0);
  renderer.render = () => { throw new Error('renderer lost'); };
  assert.throws(() => output.render(scene, view), /renderer lost/);
  assert.equal(timings.length, 2, 'failed submissions do not emit timings');
});

test('diagnostic Potato A/B reuses the same pixels and disables VHS in the alternate output', () => {
  const {scene, view, calls, output} = fixture();
  output.configure('potato', 'offscreen');
  output.render(scene, view, .77);
  assert.equal(calls.length, 2);
  const [game, composite] = calls;
  assert.equal(game.scene, scene);
  assert.equal(game.view, view);
  assert.deepEqual([game.target.width, game.target.height, game.target.samples], [576, 324, 0]);
  assert.equal(composite.target, null);
  const material = composite.scene.children[0].material;
  assert.equal(material.defines.SOFT_BLOOM, undefined);
  assert.equal(material.uniforms.exposure.value, .77 * nightExposure);
  assert.equal(renderQuality('potato').scale, .45);
  output.configure('potato', 'direct');
  output.render(scene, view, .77);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].target, null);
  assert.equal(calls[2].scene, scene);
  output.configure('potato', 'offscreen');
  output.render(scene, view, .77);
  assert.equal(calls.length, 5);
  assert.deepEqual([calls[3].target.width, calls[3].target.height], [576, 324]);
});

test('RC07 weak presets draw directly; Medium and High resolve edges with the film finish', () => {
  const {scene, view, calls, output} = fixture(undefined, true);
  for (const quality of ['low','adaptive','medium','high','potato']) {
    calls.length = 0;
    const buffered = quality === 'medium' || quality === 'high';
    output.configure(quality, 'offscreen');
    output.render(scene, view);
    assert.equal(output.direct, !buffered);
    assert.equal(calls.length, buffered ? 2 : 1);
    if (!buffered) {
      assert.equal(calls[0].target,null);
      continue;
    }
    const {target} = calls[0];
    const post = calls[1].scene.children[0].material;
    assert.deepEqual([target.width,target.height], [576,324]);
    assert.equal(target.samples,2);
    assert.equal(target.depthTexture,null);
    assert.equal(post.uniforms.film.value, 1);
    output.render(scene, view, 1, false);
    assert.equal(post.uniforms.film.value, 0, 'the daytime Chaos mode has a clean picture');
    output.configure(quality, null, false);
    assert.equal(output.direct, quality === 'medium');
    assert.doesNotMatch(post.fragmentShader, /tapeOptical|wobble|halo/);
    assert.doesNotMatch(JSON.stringify(post.defines),/CONTACT|BLOOM|EDGE_AA/);
  }
});

test('RC07 clamps color sampling to preset and hardware, leaving masks, lights and nonmipped art alone', () => {
  const model = new Group(), filter = new Texture(), baked = new Texture(), sprite = new Texture(), transparent = new Texture();
  for (const t of [filter,sprite,transparent]) t.colorSpace = SRGBColorSpace;
  sprite.generateMipmaps = false;
  model.add(new Mesh(undefined, new MeshStandardMaterial({map:filter, lightMap:baked})));
  model.add(new Mesh(undefined, new MeshStandardMaterial({map:sprite})));
  model.add(new Mesh(undefined, new MeshStandardMaterial({map:transparent,transparent:true})));
  const renderer = {capabilities:{getMaxAnisotropy:()=>6}};
  const finishes = new Map();
  sharpenFinishes(renderer, finishes, model);
  assert.equal(filter.anisotropy,6);
  assert.equal(baked.anisotropy,1);
  assert.equal(sprite.anisotropy,1);
  assert.equal(transparent.anisotropy,1);
  sharpenFinishes(renderer, finishes, model, 'adaptive');
  assert.equal(filter.anisotropy,4);
  sharpenFinishes(renderer, finishes, model, 'potato');
  assert.equal(filter.anisotropy,1);
});

test('only RC07 chooses adaptive as the initial setting for weak devices', () => {
  assert.equal(initialRenderQuality(false, {hardwareConcurrency: 2,deviceMemory: 2}), 'medium');
  assert.equal(initialRenderQuality(true, {hardwareConcurrency: 4}), 'adaptive');
  assert.equal(initialRenderQuality(true, {hardwareConcurrency: 8,deviceMemory: 4}), 'adaptive');
  assert.equal(initialRenderQuality(true, {hardwareConcurrency: 8,deviceMemory: 8}), 'medium');
  assert.equal(initialRenderQuality(true, {}), 'medium');
  assert.equal(initialRenderQuality(true, {hardwareConcurrency: 0,deviceMemory: null}), 'medium');
});
