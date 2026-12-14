import test from 'node:test';
import assert from 'node:assert/strict';
import {partBytes, readParts} from '../rc07-transfer.js';

test('separate RC07 transport parts assemble in index order', async t => {
  const last = Uint8Array.of(31, 32, 33);
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('.part1')) return new Response(last);
    assert.ok(url.endsWith('.part0'));
    return new Response(new Uint8Array(partBytes).fill(7));
  });
  const progress = [];
  const bytes = await readParts('/geometry', partBytes + last.length, p => progress.push(p));
  assert.equal(bytes[0], 7);
  assert.equal(bytes[partBytes-1], 7);
  assert.deepEqual(bytes.slice(partBytes), last);
  assert.equal(progress.at(-1), 1);
  assert.ok(progress.every((p,i) => p > (progress[i-1] ?? 0) && p <= 1));
});

for (const rangeSupported of [true, false]) {
  test('interrupted RC07 asset ' + (rangeSupported ? 'resumes at the received byte' : 'restarts on a host without Range'), async t => {
    const data = Uint8Array.of(10, 20, 30, 40);
    const requests = [];
    t.mock.method(globalThis, 'fetch', async (_url, {headers}) => {
      requests.push(headers?.Range ?? null);
      if (requests.length === 1) {
        return new Response(new ReadableStream({
          start(controller) { controller.enqueue(data.slice(0, 2)); controller.close(); },
        }));
      }
      return rangeSupported
        ? new Response(data.slice(2), {status: 206, headers: {'Content-Range': 'bytes 2-3/4'}})
        : new Response(data);
    });
    const progress = [];
    assert.deepEqual(await readParts('/geometry', data.length, p => progress.push(p)), data);
    assert.deepEqual(requests, [null, 'bytes=2-']);
    assert.equal(progress.at(-1), 1);
    assert.ok(progress.every(p => p > 0 && p <= 1));
  });
}
