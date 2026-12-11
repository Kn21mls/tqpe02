import assert from 'node:assert/strict';
import test from 'node:test';
import {PerspectiveCamera, Vector2} from 'three';
import {syncRenderViewport} from '../render-viewport.js';

function setup() {
  const calls = [], renderer = {
    width: 1408, height: 605, ratio: 1,
    getSize(size) { return size.set(this.width, this.height); },
    getPixelRatio() { return this.ratio; },
    setDrawingBufferSize(width, height, ratio) {
      this.width = width; this.height = height; this.ratio = ratio;
      calls.push([Math.floor(width * ratio), Math.floor(height * ratio)]);
    },
  };
  const camera = new PerspectiveCamera(72, 1408 / 605);
  const originalUpdate = camera.updateProjectionMatrix;
  let updates = 0;
  camera.updateProjectionMatrix = () => { updates++; originalUpdate.call(camera); };
  const size = new Vector2();
  return {calls, camera, get updates() { return updates; },
    sync: (w = 1408, h = 605, scale = 1, fov = 72) => syncRenderViewport(renderer, camera, size, w, h, scale, fov)};
}

test('no-op settings and FOV-only changes do not reset the backing store', () => {
  const view = setup();
  assert.equal(view.sync(), false);
  assert.equal(view.updates, 0);
  assert.equal(view.sync(1408, 605, 1, 78), false);
  assert.equal(view.camera.fov, 78);
  assert.equal(view.updates, 1);
  assert.deepEqual(view.calls, []);
});

test('Potato, a viewport resize, and a return to Medium each write the buffer once', () => {
  const view = setup();
  assert.equal(view.sync(1408, 605, .45), true);
  assert.equal(view.sync(1408, 605, .45), false);
  assert.equal(view.sync(1440, 720, .45), true);
  assert.equal(view.camera.aspect, 2);
  assert.equal(view.updates, 1);
  assert.equal(view.sync(1440, 720, 1), true);
  assert.deepEqual(view.calls, [[633, 272], [648, 324], [1440, 720]]);
});

test('a hidden viewport does not allocate a zero-area buffer or corrupt projection', () => {
  const view = setup();
  assert.equal(view.sync(1408, 0, .45, 78), false);
  assert.equal(view.sync(0, 605, .45, 78), false);
  assert.deepEqual(view.calls, []);
  assert.equal(view.camera.aspect, 1408 / 605);
  assert.equal(view.updates, 0);
});
