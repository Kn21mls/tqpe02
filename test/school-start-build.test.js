import assert from 'node:assert/strict';
import test from 'node:test';
import {halveField, packOf, writePack} from '../tools/build-v107-start.mjs';
import start from '../school-start.json' with {type:'json'};

test('the building and every door part come first, heavy decor last', () => {
  for (const name of ['floor_f2', 'wall_int.001', 'stair', 'stair_strip.001', 'ceiling_diag', 'door_oak', 'kz_door_light', 'stainless', 'f3_brass_handle',
    'door_glass', 'door_glass_insert', 'glass', 'f3 • f3_door_poster', 'paper_notice', 'V54 • Печать на памятках', 'values_panel', 'window_frame', 'fluor_tube'])
    assert.equal(packOf(name, 900_000), 0, name);
  assert.equal(packOf('chair_beech.003', 2_000), 1);
  assert.equal(packOf('wall_ext', 94_000), 2);
  assert.equal(packOf('plant_stem', 480_000), 2);
  assert.equal(packOf('turnstile', 2_000, [70, 0, 30], [72, 1, 33]), 0, 'light things in the first view');
  assert.equal(packOf('turnstile', 2_000, [10, 0, 30], [72, 1, 33]), 1);
});

test('a halved field averages its floor plan and restores from planar differences', () => {
  const raw = new Uint8Array(4 * 2 * 1 * 4);
  for (let i = 0; i < raw.length; i++) raw[i] = 7 * i;
  const coded = halveField(raw, [4, 2, 1]), values = coded.slice();
  for (let i = 1; i < values.length; i++) values[i] += values[i - 1];
  const mean = (x, c) => Math.floor(([0, 1].flatMap(dx => [0, 1].map(dy => raw[((dy * 4) + 2 * x + dx) * 4 + c])).reduce((a, b) => a + b) + 2) / 4);
  assert.deepEqual([...values], [0, 1, 2, 3].flatMap(c => [mean(0, c), mean(1, c)]));
});

test('a pack lists its files, and the pinned start stays small enough for school internet', () => {
  const pack = writePack([['a', Buffer.from('one')], ['b', Buffer.from('three')]]);
  const size = pack.readUInt32LE(0);
  assert.deepEqual(JSON.parse(pack.toString('utf8', 4, 4 + size)), [['a', 3], ['b', 5]]);
  assert.equal(pack.toString('utf8', 4 + size), 'onethree');
  assert.equal(start.files.length, 5);
  // v107 has more school in it than v101 (1.4 MB, 8.3 MB in all).
  assert.ok(start.files[0].transfer < 2_000_000);
  assert.ok(start.files.reduce((sum, file) => sum + file.transfer, 0) < 10_500_000);
});
