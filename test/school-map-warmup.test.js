import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate} from 'node:timers/promises';
import {cancelSchoolWarmup, takeWarmSchoolGeometry, warmSchoolGeometry} from '../school-map.js';

const bytes = new Uint8Array([1, 2, 3, 4]);
const geometry = {url: 'maps/school-test.glb', bytes: bytes.length};

test('a later warmup retries an unconsumed failure without an automatic request', async t => {
  t.after(cancelSchoolWarmup);
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    fetch.mock.callCount() === 0 ? new Response(null, {status: 503}) : new Response(bytes));

  warmSchoolGeometry(geometry);
  await setImmediate();
  assert.equal(fetch.mock.callCount(), 1);
  warmSchoolGeometry(geometry);
  assert.deepEqual(new Uint8Array(await takeWarmSchoolGeometry(geometry, () => {})), bytes);
  assert.equal(fetch.mock.callCount(), 2);
});

test('a successful warmup stays reusable and reports completed progress', async t => {
  t.after(cancelSchoolWarmup);
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(bytes));
  warmSchoolGeometry(geometry);
  warmSchoolGeometry(geometry);
  await setImmediate();
  warmSchoolGeometry(geometry);
  const progress = [];
  const buffer = await takeWarmSchoolGeometry(geometry, value => progress.push(value));

  assert.deepEqual(new Uint8Array(buffer), bytes);
  assert.deepEqual(progress, [1]);
  assert.equal(fetch.mock.callCount(), 1);
});

test('a cancelled request settling late cannot evict its same-URL replacement', async t => {
  t.after(cancelSchoolWarmup);
  let rejectOld;
  const old = new Promise((_, reject) => { rejectOld = reject; });
  const fetch = t.mock.method(globalThis, 'fetch', () =>
    fetch.mock.callCount() === 0 ? old : Promise.resolve(new Response(bytes)));
  warmSchoolGeometry(geometry);
  const {signal} = fetch.mock.calls[0].arguments[1];

  cancelSchoolWarmup();
  assert.equal(signal.aborted, true);
  warmSchoolGeometry(geometry);
  rejectOld(new Error('Cancelled'));
  await setImmediate();

  assert.deepEqual(new Uint8Array(await takeWarmSchoolGeometry(geometry, () => {})), bytes);
  assert.equal(fetch.mock.callCount(), 2);
});
