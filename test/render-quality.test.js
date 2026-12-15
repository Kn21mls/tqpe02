import {Group, Mesh, MeshStandardMaterial, PerspectiveCamera, SRGBColorSpace, Texture} from 'three';
import assert from 'node:assert/strict';
import test from 'node:test';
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
  assert.deepEqual(calls, [{scene, view, target: null, tone: .8 * .77}]);
  assert.equal(renderer.toneMappingExposure, .8);
  renderer.render = () => { throw new Error('renderer lost'); };
  assert.throws(() => output.render(scene, view, .77), /renderer lost/);
  assert.equal(renderer.toneMappingExposure, .8);
});

test('switching presets releases the unused target and restores bloom and scene MSAA', () => {
  const {scene, view, calls, output} = fixture();
  output.configure('high', true);
  output.render(scene, view);
  const target = calls[0].target;
  const post = calls[1].scene.children[0].material;
  assert.equal(target.samples, 2);
  assert.equal(post.defines.SOFT_BLOOM, 1);
  assert.equal(post.defines.CONTACT,1);
  assert.equal(target.depthTexture,post.uniforms.sceneDepth.value);
  assert.equal(post.uniforms.depthCamera.value.x,.1);
  let disposals = 0;
  target.addEventListener('dispose', () => disposals++);
  output.configure('potato', true);
  output.configure('potato', true);
  assert.equal(disposals, 1);
  calls.length = 0;
  output.render(scene, view);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].target, null);
  output.configure('low', true);
  calls.length = 0;
  output.render(scene, view, .77);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].target, target);
  assert.equal(target.samples, 0);
  assert.equal(target.depthTexture,null);
  assert.equal(post.defines.CONTACT, undefined);
  assert.equal(post.defines.SOFT_BLOOM, undefined);
  assert.equal(post.uniforms.exposure.value, .77);
  output.configure('high', true);
  assert.equal(target.samples, 2);
  assert.equal(post.defines.SOFT_BLOOM, 1);
});

test('tracking loss uses the existing composite and draws a final clean frame', () => {
  const {scene, view, calls, output} = fixture();
  output.configure('medium', true);
  output.loseTracking(.56);
  output.render(scene, view);
  assert.equal(calls.length, 2);
  const tracking = calls[1].scene.children[0].material.uniforms.tracking.value;
  assert.deepEqual(tracking.toArray(), [.56, 1]);
  assert.equal(output.advanceTracking(.18), true);
  assert.equal(tracking.y, .5);
  assert.equal(output.advanceTracking(.21), true);
  assert.equal(tracking.y, 0);
  assert.equal(output.advanceTracking(.01), false);
  output.loseTracking(.4);
  assert.equal(output.advanceTracking(.01, true), true);
  assert.equal(tracking.y, 0);
  for (const [quality, enabled] of [['high',false], ['potato',true]]) {
    output.configure('medium',true);
    output.loseTracking(.45);
    output.configure(quality, enabled);
    output.loseTracking(.51);
    assert.equal(output.advanceTracking(.01), false);
  }
});

test('optional pass diagnostics isolate target preparation, scene submit and fullscreen submit', () => {
  const timings = [];
  const {scene, view, calls, renderer, output} = fixture(data => timings.push(data));
  output.configure('medium', true);
  output.render(scene, view);
  output.configure('potato', true);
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
  output.configure('potato', true, 'offscreen');
  output.render(scene, view, .77);
  assert.equal(calls.length, 2);
  const [game, composite] = calls;
  assert.equal(game.scene, scene);
  assert.equal(game.view, view);
  assert.deepEqual([game.target.width, game.target.height, game.target.samples], [576, 324, 0]);
  assert.equal(composite.target, null);
  const material = composite.scene.children[0].material;
  assert.equal(material.defines.SOFT_BLOOM, undefined);
  assert.equal(material.uniforms.effect.value, 0);
  assert.equal(material.uniforms.exposure.value, .77);
  assert.equal(renderQuality('potato').scale, .45);
  output.configure('potato', true, 'direct');
  output.render(scene, view, .77);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].target, null);
  assert.equal(calls[2].scene, scene);
  output.configure('potato', true, 'offscreen');
  output.render(scene, view, .77);
  assert.equal(calls.length, 5);
  assert.deepEqual([calls[3].target.width, calls[3].target.height], [576, 324]);
});

test('RC07 weak and Medium presets draw directly; High only resolves MSAA', () => {
  const {scene, view, calls, output} = fixture(undefined, true);
  for (const quality of ['low','adaptive','medium','high','potato']) {
    calls.length = 0;
    output.configure(quality, true, 'offscreen');
    output.loseTracking(.5);
    assert.equal(output.advanceTracking(.01), false);
    output.render(scene, view);
    assert.equal(output.direct, quality !== 'high');
    assert.equal(calls.length, quality === 'high' ? 2 : 1);
    if (quality !== 'high') {
      assert.equal(calls[0].target,null);
      continue;
    }
    const {target} = calls[0];
    const post = calls[1].scene.children[0].material;
    assert.deepEqual([target.width,target.height], [576,324]);
    assert.equal(target.samples,2);
    assert.equal(target.depthTexture,null);
    assert.doesNotMatch(post.fragmentShader, /grain|tapeOptical|wobble|halo/);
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
