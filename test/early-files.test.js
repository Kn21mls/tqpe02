import test from 'node:test';
import assert from 'node:assert/strict';
import {receiveEarlyFiles, worthStaying} from '../early-files.js';

test('Start pressed mid-file waits only when that is quicker than fetching it again', () => {
  const MB = 1e6;
  assert.ok(Math.abs(worthStaying({total: 3.7*MB, has: 2*MB, elapsed: 4}) - 3.4) < .01, 'four seconds of work are kept');
  assert.equal(worthStaying({total: 3.7*MB, has: .2*MB, elapsed: .4}), 0, 'just begun: go');
  assert.equal(worthStaying({total: 3.7*MB, has: 1*MB, elapsed: 10}), 0, 'a crawling line: do not hold the player');
  assert.equal(worthStaying({total: 3.7*MB, has: 3.7*MB, elapsed: 4}), 0, 'already here');
  assert.equal(worthStaying({total: 0, has: 1*MB, elapsed: 1}), 0, 'unknown length');
  assert.equal(worthStaying({total: 3.7*MB, has: 0, elapsed: 3}), 0, 'nothing arrived yet');
});

test('scripts come side by side, large files after them and one by one', async () => {
  const list = [...Array.from({length: 9}, (_, i) => `/s${i}.js`), '/a.glb.gz', '/b.bin'], log = [];
  let open = 0, most = 0;
  const real = globalThis.fetch;
  globalThis.fetch = async url => {
    if (url.endsWith('.json')) return {json: async () => list};
    most = Math.max(most, ++open);
    if (!url.endsWith('.js')) assert.equal(open, 1, url + ' travels alone');
    await new Promise(resolve => setTimeout(resolve, 2));
    open--; log.push(url);
    return new Response(new Uint8Array(8));
  };
  try {
    await receiveEarlyFiles();
    assert.equal(most, 6);
    assert.deepEqual([...log].sort(), [...list].sort());
    assert.deepEqual(log.slice(-2), ['/a.glb.gz', '/b.bin']);
    log.length = 0;
    await receiveEarlyFiles(() => true);
    assert.deepEqual(log, [], 'a page that needs the network gets it');
  } finally { globalThis.fetch = real; }
});
