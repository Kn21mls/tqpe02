import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {siteMatchesRelease} from '../tools/wait-for-room-site.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const bundle = (entry, name, chunk) => ({'index.html':'menu', 'school-map.json':'map', 'room-service.json':'worker',
  '_build/app.js':entry, ['_build/chunks/' + name + '.js']:chunk});
const expected = data => new Map(Object.entries(data).map(([name, value]) => [name, hash(value)]));

test('Worker gate accepts either complete build of the exact release', async () => {
  const clean = bundle('uses A', 'A', 'known SHA clean');
  const dirty = bundle('uses B', 'B', 'known SHA dirty');
  const fingerprints = [expected(clean), expected(dirty)];
  for (const served of [clean, dirty]) {
    const requests = new Map();
    assert.equal(await siteMatchesRelease(fingerprints, async name => {
      requests.set(name, (requests.get(name) ?? 0) + 1);
      return served[name];
    }), true);
    assert.ok([...requests.values()].every(count => count === 1));
  }
  for (const served of [
    {...dirty, '_build/app.js': clean['_build/app.js']},
    {...dirty, '_build/chunks/B.js':'different SHA'},
    {...dirty, 'room-service.json':'changed transport'},
    {...dirty, 'school-map.json':'changed map'},
  ]) assert.equal(await siteMatchesRelease(fingerprints, name => served[name]), false);
  assert.equal(await siteMatchesRelease(fingerprints, () => { throw new Error('offline'); }), false);
});
