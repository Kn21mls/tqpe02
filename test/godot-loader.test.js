import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { isSchoolPack, patchGodotLoader, patchGodotShell, schoolPackReader } from '../tools/godot-loader.mjs';

const origin = 'https://game.test';
const pack = origin + '/godot/rc07-shared-' + 'b'.repeat(64) + '.pck';
const block = 1024 * 1024;
const engine = readFileSync(new URL('../dist/godot/index.js', import.meta.url), 'utf8');

test('the Godot shell only starts the existing WASM early, preserving the rest byte for byte', () => {
  const hint = '<link rel="preload" href="index.wasm" as="fetch" crossorigin fetchpriority="low">';
  const shell = readFileSync(new URL('../dist/godot/index.html', import.meta.url), 'utf8').replace('\n' + hint, '');
  const patched = patchGodotShell(shell);
  assert.ok(patched.indexOf(hint) >= 0 && patched.indexOf(hint) < patched.indexOf('</head>'));
  assert.equal(patched.replace('\n' + hint, ''), shell);
  assert.equal(patchGodotShell(patched), patched);
  const unrelated = shell.replace('<script src="index.js"></script>', '<script src="new-engine.js"></script>');
  assert.equal(patchGodotShell(unrelated), unrelated);
  const existing = shell.replace('</head>', '<link href="./index.wasm" rel="preload">\n</head>');
  assert.equal(patchGodotShell(existing), existing);
});

test('only exact, same-origin, successful world packs and engine retries are eligible', () => {
  const res = {url: pack, status: 200, body: {}};
  for (const url of [pack, pack.replace('shared-', 'solo-'), pack + '?retry=1234']) {
    assert.equal(isSchoolPack({...res, url}, origin), true);
  }
  for (const url of [
    '', undefined, 'invalid url', pack.replace(origin, 'https://game.test.invalid'), pack.replace('godot', 'other'),
    pack.replace('shared-', 'shared-a'), pack.replace('bb', 'zz'), pack + '?retry=xyz',
    pack + '?query=1', origin + '/godot/index.pck', origin + '/api/room',
  ]) assert.equal(isSchoolPack({...res, url}, origin), false);
  for (const other of [{body: null}, {redirected: true}, {status: 206}, {status: 404}]) {
    assert.equal(isSchoolPack({...res, ...other}, origin), false);
  }
});

test('reader coalesces packets up to one requested block, preserves order and tail, no read-ahead', async () => {
  const input = Uint8Array.from({length: 3 * block + 87}, (_, i) => i % 251);
  const sizes = [...Array(16).fill(block / 16), 0, 13, 2 * block + 22, 52];
  let offset = 0;
  const source = {
    async read() {
      if (!sizes.length) return {done: true};
      const start = offset;
      offset += sizes.shift();
      return {value: input.subarray(start, offset), done: false};
    },
  };
  const reader = schoolPackReader(source);
  let total = 0;
  for (const size of [block, block, block, 87]) {
    const result = await reader.read();
    assert.equal(result.done, false);
    assert.deepEqual(result.value, input.subarray(total, total + size));
    total += size;
    if (total === block) assert.equal(offset, block);
  }
  assert.equal((await reader.read()).done, true);
  assert.equal((await reader.read()).done, true);
});

test('reproducible export adapter rejects incompatible engines', () => {
  const adapted = patchGodotLoader(engine);
  assert.doesNotThrow(() => new vm.Script(adapted));
  assert.equal(patchGodotLoader(adapted), adapted);
  assert.throws(() => patchGodotLoader('var GodotFetch={};'), /Unsupported/);
  assert.throws(() => patchGodotLoader('var GodotFetch={};function _godot_js_fetch_create(){}'), /Check GodotFetch/);
});

// Exercise the emitted glue, including transport errors and real stream
// cancellation, rather than merely checking that a replacement string exists.
function mockEngine() {
  const js = patchGodotLoader(engine);
  const glue = js.slice(js.indexOf('/* NIS school pack streaming */'), js.indexOf('function _godot_js_fetch_create('));
  const ids = new Map();
  const context = {URL, location: {origin}, GodotRuntime: {error() {}}, IDHandler: {
    get: key => ids.get(key), remove: key => ids.delete(key),
  }};
  vm.runInNewContext(glue, context);
  const response = (stream, url = pack) => ({url, body: stream, headers: new Headers(), status: 200});
  const connect = (stream, url) => {
    const res = response(stream, url);
    const state = {request: Promise.resolve(res), chunks: []};
    ids.set(1, state);
    context.GodotFetch.onresponse(1, res);
    return state;
  };
  return {connect, io: context.GodotFetch};
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test('HTTP bridge preserves single-chunk semantics, explicit EOF and unrelated network requests', async () => {
  const {connect, io} = mockEngine();
  const bytes = new Uint8Array(block * 2 + 77);
  const stream = () => new ReadableStream({start(c) {c.enqueue(bytes); c.close()}});
  const state = connect(stream());
  for (const n of [block, block, 77]) {
    io.read(1);
    io.read(1);
    await tick();
    assert.equal(state.chunks.length, 1);
    assert.equal(state.chunks.pop().length, n);
    assert.equal(state.done, false);
  }
  io.read(1);
  await tick();
  assert.equal(state.done, true);
  io.free(1);
  for (const url of [origin + '/api/room', '', 'relative']) {
    const other = connect(stream(), url);
    io.read(1);
    await tick();
    assert.equal(other.chunks[0].length, bytes.length);
  }
});

test('network error propagates instead of turning partial download into success', async () => {
  const {connect, io} = mockEngine();
  let controller;
  const state = connect(new ReadableStream({start(c) {controller = c; c.enqueue(new Uint8Array(17))}}));
  io.read(1);
  await tick();
  const error = new Error('disconnected');
  controller.error(error);
  await tick();
  assert.equal(state.error, error);
  assert.equal(state.chunks.length, 0);
});

test('leaving during a partial read cancels the body and drops unfinished bytes', async () => {
  const {connect, io} = mockEngine();
  let cancelled = 0;
  const state = connect(new ReadableStream({
    start(c) {c.enqueue(new Uint8Array(7))},
    cancel() {cancelled++},
  }));
  io.read(1);
  await tick();
  io.free(1);
  await tick();
  assert.equal(cancelled, 1);
  assert.equal(state.chunks.length, 0);
});
