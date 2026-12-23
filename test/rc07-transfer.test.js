import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {download, partBytes, readParts} from '../rc07-transfer.js';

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

const gzipped = data => new Uint8Array(gzipSync(data));

test('a gzip copy is preferred; a damaged or missing one falls back to the plain piece', async t => {
  const data = new Uint8Array(5000).fill(9);
  for (const [name, reply] of [['good', () => new Response(gzipped(data))], ['missing', () => new Response('', {status:404})], ['short', () => new Response(gzipped(data.slice(1)))]]) {
    const seen = [];
    t.mock.method(globalThis, 'fetch', async url => {
      seen.push(url);
      return url.endsWith('.gz') ? reply() : new Response(data);
    });
    const progress = [];
    assert.deepEqual(await readParts('/map', data.length, p => progress.push(p), {gzip:true}), data, name);
    assert.deepEqual(seen, name === 'good' ? ['/map.part0.gz'] : ['/map.part0.gz', '/map.part0'], name);
    assert.equal(progress.at(-1), 1);
  }
});

test('a dropped line continues from the received byte and only gives up without progress', async t => {
  const data = Uint8Array.of(1, 2, 3, 4, 5, 6), ranges = [];
  let replies = 0;
  t.mock.method(globalThis, 'fetch', async (_url, {headers}) => {
    ranges.push(headers?.Range ?? null);
    const from = Number(/\d+/.exec(headers?.Range ?? '0')[0]);
    if (++replies % 2 === 0) throw TypeError('network');
    const body = data.slice(from, from + 2);
    return new Response(body, from ? {status:206, headers:{'Content-Range':`bytes ${from}-5/6`}} : {headers:{'Content-Length':'6'}});
  });
  assert.deepEqual(await download('/pack', {wait:0}), data);
  assert.deepEqual(ranges, [null, 'bytes=2-', 'bytes=2-', 'bytes=4-', 'bytes=4-'].slice(0, ranges.length));
  t.mock.method(globalThis, 'fetch', async () => { throw TypeError('offline'); });
  await assert.rejects(download('/pack', {wait:0, tries:3}), /offline/);
  assert.equal(globalThis.fetch.mock.callCount(), 3);
  t.mock.method(globalThis, 'fetch', async () => new Response('', {status:404}));
  await assert.rejects(download('/pack', {wait:0}), {status:404});
  assert.equal(globalThis.fetch.mock.callCount(), 1);
});

test('stopping a download ends its wait at once', async t => {
  const stop = new AbortController();
  t.mock.method(globalThis, 'fetch', async () => { throw TypeError('offline'); });
  const job = download('/pack', {signal:stop.signal, wait:60_000});
  setTimeout(() => stop.abort(), 5);
  await assert.rejects(job, {name:'AbortError'});
});

test('progress adds up while three compressed pieces arrive side by side', async t => {
  const bytes = 768000 * 4 + 500, whole = new Uint8Array(bytes).map((_, i) => i * 7 % 251), steps = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const index = Number(/part(\d+)\.gz$/.exec(url)[1]);
    const packed = gzipSync(whole.subarray(index * 768000, (index + 1) * 768000)), half = packed.length >> 1;
    return new Response(new ReadableStream({async start(controller) {
      for (const piece of [packed.subarray(0, half), packed.subarray(half)]) {
        await new Promise(resolve => setTimeout(resolve, 2 + index % 3));
        controller.enqueue(new Uint8Array(piece));
      }
      controller.close();
    }}), {headers:{'Content-Length':String(packed.length)}});
  });
  const result = await readParts('maps/a.glb', bytes, value => steps.push(value), {gzip:true});
  assert.deepEqual(result, whole);
  assert.ok(steps.every((value, i) => !i || value >= steps[i - 1]), 'never runs backwards');
  assert.equal(steps.at(-1), 1);
});
