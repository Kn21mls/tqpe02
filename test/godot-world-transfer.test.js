import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createWorldPackTransfer, patchGodotWorldTransfer } from '../tools/godot-world-transfer.mjs';

const page = 'https://nis.test/godot/index.html';
const pack = 'https://nis.test/godot/rc07-shared-' + 'b'.repeat(64) + '.pck';
const solo = pack.replace('-shared-', '-solo-');
const wait = () => new Promise(resolve => setImmediate(resolve));

async function settle(transfer) {
  for (let i = 0; i < 250 && transfer.state === 'pending'; i++) await wait();
  assert.notEqual(transfer.state, 'pending', 'transfer did not settle');
  return transfer.state;
}
function response(...pieces) {
  return new Response(new ReadableStream({start(c) { pieces.forEach(x => c.enqueue(x)); c.close(); }}));
}

test('direct transfer streams exactly once, never publishes a partial file, and retains qualified retries', async () => {
  const calls = [], writes = [];
  let stream;
  const loader = createWorldPackTransfer(page, (...args) => writes.push(args), async (url, opts) => {
    calls.push([url, opts]);
    return new Response(new ReadableStream({start(c) { stream = c; c.enqueue(Uint8Array.of(2, 3)); }}));
  });
  const x = loader.start(pack + '?retry=1000', 5);
  await wait();
  assert.equal(x.received, 2);
  assert.equal(x.state, 'pending');
  assert.deepEqual(writes, []);
  assert.equal(loader.start(pack, 5), null, 'must not start a concurrent copy of the same pack');
  stream.enqueue(Uint8Array.of(1, 9, 6));
  stream.close();
  assert.equal(await settle(x), 'ready');
  assert.deepEqual(writes, [['/tmp/' + new URL(pack).pathname.split('/').pop(), Uint8Array.of(2, 3, 1, 9, 6)]]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], pack + '?retry=1000');
  assert.equal(calls[0][1].redirect, 'error');
  assert.equal(calls[0][1].credentials, 'same-origin');
});

test('no requests for cross-origin, wrong-directory, false hash, invalid size, or nonpack routes', () => {
  let calls = 0;
  const loader = createWorldPackTransfer(page, () => assert.fail('wrote invalid file'), async () => calls++);
  for (const url of [pack.replace('.test', '.test.invalid'), pack.replace('/godot/', '/api/'),
    pack + '?retry=1&room=a', pack.replace('bbb', 'aa'), '../index.pck', '', pack + '#file']) {
    assert.equal(loader.start(url, 12), null, url);
  }
  for (const size of [0, -4, Infinity, .1, 96 * 1024 * 1024 + 1]) assert.equal(loader.start(pack, size), null);
  assert.equal(calls, 0);
});

test('rejects truncated and oversized responses and releases reservations for retries', async () => {
  const results = [response(new Uint8Array(2)), response(new Uint8Array(4)),
    new Response(null, {status: 403}), response(new Uint8Array(3))];
  const writes = [];
  const loader = createWorldPackTransfer(page, (...args) => writes.push(args), async () => results.shift());
  for (let i = 0; i < 3; i++) assert.equal(await settle(loader.start(solo, 3)), 'failed');
  assert.deepEqual(writes, []);
  assert.equal(await settle(loader.start(solo + '?retry=420', 3)), 'ready');
  assert.equal(writes[0][1].byteLength, 3);
});

test('aborting an incomplete stream never installs bytes from the cancelled session', async () => {
  let originAbort = 0;
  const writes = [];
  const loader = createWorldPackTransfer(page, (...args) => writes.push(args), async (_url, {signal}) =>
    new Response(new ReadableStream({start(c) {
      c.enqueue(Uint8Array.of(1));
      signal.addEventListener('abort', () => { originAbort++; c.error(new DOMException('cancelled', 'AbortError')); });
    }})));
  const session = loader.start(pack, 5);
  await wait();
  assert.equal(session.received, 1);
  session.cancel();
  assert.equal(await settle(session), 'cancelled');
  assert.equal(originAbort, 1);
  assert.deepEqual(writes, []);
});

test('timeout aborts a stalled transport and never retains a reservation', async () => {
  let call = 0;
  const loader = createWorldPackTransfer(page, () => {}, async (_url, {signal}) => {
    if (call++) return response(Uint8Array.of(1));
    return await new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
  }, 10);
  const x = loader.start(pack, 1);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(x.state, 'cancelled');
  assert.equal(await settle(loader.start(pack, 1)), 'ready');
});

test('Godot bridge injection is reversible against the checked-in engine shape, deterministic and idempotent', () => {
  const original = readFileSync(new URL('../dist/godot/index.js', import.meta.url), 'utf8');
  const patched = patchGodotWorldTransfer(original);
  assert.equal(patchGodotWorldTransfer(patched), patched);
  assert.doesNotThrow(() => new vm.Script(patched));
  assert.throws(() => patchGodotWorldTransfer('var Godot = {}'), /after updating the engine/);
  const start = patched.indexOf('/* NIS browser school transfer */');
  const end = patched.indexOf('GodotOS.atexit', start);
  assert.equal(patched.slice(0, start) + patched.slice(end), original);
  const window = {};
  const put = (...args) => writes.push(args);
  const writes = [];
  vm.runInNewContext(patched.slice(start, end), {window, ReadableStream,
    location:{href:page}, FS:{writeFile:put}, fetch:async () => response(Uint8Array.of(5)),
    AbortController, URL, setTimeout, clearTimeout, Uint8Array});
  assert.equal(typeof window.nisWorldPackTransfer.start, 'function');
});
