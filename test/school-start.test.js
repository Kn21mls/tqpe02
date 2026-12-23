import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {readFile, access} from 'node:fs/promises';
import test from 'node:test';
import {halveField, writePack} from '../tools/build-v101-start.mjs';
import {authoredTextures, canStartFast, joinSchool, openPack, packLook, packModel, readPack, sharpen} from '../school-start.js';
import {Texture} from 'three';
import plan from '../school-start.json' with {type:'json'};

test('only the pinned school takes the fast start', () => {
  assert.equal(canStartFast(plan.geometry), true);
  assert.equal(canStartFast('0'.repeat(64)), false);
});

test('a pack opens into its files and refuses a cut one', () => {
  const data = writePack([['scene', Buffer.from('{}')], ['geometry', Buffer.of(1, 2, 3, 4)], ['images', Buffer.of(5, 6, 7, 8)]]);
  const pack = openPack(new Uint8Array(data));
  assert.deepEqual([...pack.get('geometry')], [1, 2, 3, 4]);
  assert.throws(() => openPack(new Uint8Array(data.subarray(0, -1))), /Damaged/);
  const model = new DataView(packModel(pack));
  assert.equal(model.getUint32(0, true), 0x46546c67);
  assert.equal(model.getUint32(8, true), model.byteLength);
  assert.equal(model.getUint32(12, true), 4, 'JSON is padded to four bytes');
});

test('a wrong pack is asked for once more past the cache, then refused', async t => {
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url, {cache}) => { seen.push(cache); return new Response(gzipSync(Buffer.from('other'))); });
  await assert.rejects(readPack(0), /does not match/);
  assert.deepEqual(seen, ['default', 'reload']);
  await assert.rejects(joinSchool([], new Map([['scene', Buffer.from('{}')], ['images', Buffer.alloc(0)]])), /does not match/);
});

test('the small lighting field decodes back to four channels per cell', () => {
  const raw = new Uint8Array(256 * 192 * 24 * 4);
  for (let i = 0; i < raw.length; i++) raw[i] = i % 4 * 60 + (i >> 14) % 9;
  const [field, width, height, depth] = packLook(new Map([['field', halveField(raw)]])).field();
  assert.equal(field.length, width * height * depth * 4);
  const x = 40, y = 30, z = 7;
  for (let c = 0; c < 4; c++) assert.ok(Math.abs(field[((z * height + y) * width + x) * 4 + c] - raw[((z * 192 + 2 * y) * 256 + 2 * x) * 4 + c]) <= 1);
});

test('a sharper picture keeps the texture object and releases the old storage first', () => {
  const texture = new Texture({width:4, height:4}), calls = [], old = texture.source;
  texture.addEventListener('dispose', () => calls.push(texture.source === old ? 'released old' : 'released new'));
  sharpen(texture, {width:64, height:64}, {initTexture:item => calls.push(item === texture && item.image.width)});
  assert.deepEqual(calls, ['released old', 64]);
});

test('late pictures find their textures even after the loader cloned them for a second UV set', async () => {
  const material = {}, images = plan.authored.map(() => new Texture({width:4, height:4}));
  images.forEach((texture, i) => { material['map' + i] = i % 2 ? texture.clone() : texture; });
  const found = await authoredTextures({
    scene:{traverse:visit => visit({material})},
    parser:{json:{textures:plan.authored.map(source => ({source}))}, getDependency:async (_, index) => images[index]},
  });
  plan.authored.forEach((index, i) => assert.deepEqual([...found.get(index)], [material['map' + i]]));
});
