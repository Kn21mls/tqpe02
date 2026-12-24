import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {readStreamGlb, writeGlb} from '../tools/build-map-stream.mjs';
import {secondsLeft} from '../round-start.js';
import {sameGeometry, withPictures} from '../tools/build-round-start.mjs';

// The real packs are verified by check:dist; this small map has the same shape:
// a compressed stream, a plain stream and two embedded pictures between them.
function smallMap() {
  const stream = Uint8Array.from({length:40}, (_, i) => i), plain = Uint8Array.from({length:12}, (_, i) => 200 + i);
  const photo = Buffer.from('a photograph of the hall!'), dot = Buffer.from('dot1');
  const bin = Buffer.concat([stream, photo, Buffer.alloc(3), plain, dot]);
  return writeGlb({asset:{version:'2.0'}, scene:0, scenes:[{nodes:[0]}], nodes:[{mesh:0}], meshes:[{primitives:[{attributes:{POSITION:0}}]}],
    accessors:[{bufferView:0, count:3}, {bufferView:2, count:1}], materials:[{name:'wall'}], textures:[{source:0}, {source:1}], samplers:[],
    images:[{name:'hall', mimeType:'image/jpeg', bufferView:1}, {name:'dot', mimeType:'image/png', bufferView:3}],
    bufferViews:[{buffer:1, byteOffset:0, byteLength:96, extensions:{EXT_meshopt_compression:{buffer:0, byteOffset:0, byteLength:40, byteStride:12, count:8, mode:'ATTRIBUTES'}}},
      {buffer:0, byteOffset:40, byteLength:photo.length}, {buffer:0, byteOffset:68, byteLength:12}, {buffer:0, byteOffset:80, byteLength:4}],
    buffers:[{byteLength:bin.length}, {byteLength:96, extensions:{EXT_meshopt_compression:{fallback:true}}}]}, bin);
}
const imageOf = (file, index) => {
  const {gltf, bin} = readStreamGlb(file), view = gltf.bufferViews[gltf.images[index].bufferView];
  return [gltf.images[index].mimeType, bin.subarray(view.byteOffset, view.byteOffset + view.byteLength).toString()];
};

test('the round pack belongs to the network map the rooms use', async () => {
  const read = async path => JSON.parse(await readFile(new URL('../' + path, import.meta.url)));
  assert.equal((await read('round-start.json')).geometry, (await read('dist/room-305/school-map.json')).geometry.sha256);
});

test('small pictures leave the geometry byte for byte the same', () => {
  const core = smallMap(), {file, authored} = withPictures(core, () => Buffer.from('small photo'));
  assert.ok(sameGeometry(core, file));
  assert.deepEqual(imageOf(file, 0), ['image/webp', 'small photo']);
  // A picture that is already smaller than its preview stays as authored.
  assert.deepEqual(imageOf(file, 1), ['image/png', 'dot1']);
  assert.deepEqual(authored.map(({small}) => small), [true, false]);
});

test('one changed vertex byte is not the same geometry', () => {
  const core = smallMap(), broken = Buffer.from(withPictures(core, () => Buffer.from('small photo')).file);
  broken[28 + broken.readUInt32LE(12) + 5] ^= 1;
  assert.equal(sameGeometry(core, broken), false);
});

test('a round that is seconds away waits, a slow line opens the building for a walk', () => {
  const total = 7e6, had = 1.4e6;
  assert.equal(secondsLeft({total, had, has:total, elapsed:.7, speed:1}), 0);
  // The first burst promised half a second; the building took its bytes far slower.
  assert.ok(secondsLeft({total, had, has:4.9e6, elapsed:.7, speed:.4e6}) > 4);
  assert.ok(secondsLeft({total, had, has:4.9e6, elapsed:.7}) < 1);
  // Silence since the request, but a quick line until then: the probe is heard.
  assert.ok(secondsLeft({total, had, has:had, elapsed:.7, speed:9e6}) > 4);
});
