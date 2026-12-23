import assert from 'node:assert/strict';
import test from 'node:test';
import {BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial, Scene, Texture} from 'three';
import {giveMissingUV} from '../rc07.js';

function board(channel, uv) {
  const geometry = new BufferGeometry(), map = new Texture();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(9), 3));
  if (uv) geometry.setAttribute('uv', new BufferAttribute(new Float32Array(6).fill(.5), 2));
  map.channel = channel;
  return new Mesh(geometry, new MeshStandardMaterial({map}));
}

test('a board exported without a UV set gets one, and proper boards are left alone', () => {
  const scene = new Scene(), broken = board(4294967295, false), good = board(0, true), plain = new Mesh(new BufferGeometry(), new MeshStandardMaterial());
  scene.add(broken, good, plain);
  giveMissingUV(scene);
  assert.equal(broken.material.map.channel, 0);
  assert.deepEqual([broken.geometry.attributes.uv.count, broken.geometry.attributes.uv.itemSize], [3, 2]);
  assert.equal(good.geometry.attributes.uv.array[0], .5);
});
