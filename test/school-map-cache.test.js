import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Matrix4} from 'three';
import {packSchoolInteractions, readOptionalMapCache, readSchoolInteractions, schoolInteractionsURL} from '../tools/school-map-cache.js';

const map = {version: 'a'.repeat(64), geometry: {sha256: 'b'.repeat(64)}};

function layout() {
  return {
    covers: [{id: 'desk-a', prop: 'desk#x', entry: [1, 2, 3], threshold: [1, 0, 3]}],
    doors: [{key: 'door-a', center: [2, 1, 2], matrix: new Matrix4().toArray(), min: [0, 0, 0], max: [1, 2, 1]}],
  };
}

test('school interaction metadata is lossless and rejects stale, singular or ambiguous descriptors', () => {
  assert.match(schoolInteractionsURL(map), /^maps\/interactions-v1-[a-f0-9]{64}\.json$/);
  const raw = layout();
  assert.deepEqual(readSchoolInteractions(packSchoolInteractions(map, raw), map), raw);
  for (const change of [
    x => x.version = 'stale',
    x => x.geometrySha256 = 'stale',
    x => x.interactions.doors[0].matrix.fill(0),
    x => x.interactions.doors[0].min = [0, 4, 0],
    x => x.interactions.covers[0].entry[1] = '2',
    x => x.interactions.covers.push(x.interactions.covers[0]),
  ]) {
    const data = packSchoolInteractions(map, layout());
    change(data);
    assert.throws(() => readSchoolInteractions(data, map), /Invalid school interaction metadata/);
  }
});

test('LAN can fall back for a missing metadata file without removing live geometry', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'nis-map-cache-'));
  try {
    const path = join(dir, 'cache.json');
    const decode = data => readSchoolInteractions(data, map);
    assert.equal(await readOptionalMapCache(path, decode), null);
    const contents = packSchoolInteractions(map, layout());
    await writeFile(path, JSON.stringify(contents));
    assert.deepEqual(await readOptionalMapCache(path, decode), contents.interactions);
  } finally { await rm(dir, {recursive: true, force: true}); }
});
