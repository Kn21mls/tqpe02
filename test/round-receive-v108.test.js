import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {readFile} from 'node:fs/promises';
import {writePack} from '../tools/build-v108-start.mjs';
import {sharedPack} from '../round-start.js';
import {roundBytes, canStartRound, authored} from '../round-start-v108.js';
import plan from '../school-start.json' with {type:'json'};

test('Hunt and rooms complete the foyer without a second building or field', async () => {
  const map = JSON.parse(await readFile(new URL('../dist/room-305/school-v108.json', import.meta.url)));
  assert.ok(canStartRound(map.geometry.sha256));
  assert.ok(!canStartRound('wrong-map'));
  assert.deepEqual(authored, plan.authored);
  const first = plan.files.slice(0, 4).reduce((sum, file) => sum + file.transfer, 0);
  assert.equal(roundBytes + plan.files[0].transfer, first);
  assert.ok(first < 11_000_000);
});

const data = writePack([['geometry', Buffer.from('chair')]]);
const valid = gzipSync(data);
const file = {url:'one', transfer:valid.length, sha256:createHash('sha256').update(data).digest('hex')};

test('warm-up and play share a transfer and only the damaged part retries', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, {cache}) => {
    calls.push([url, cache]);
    return new Response(url === 'two' && calls.length <= 3 ? Buffer.from('bad') : valid);
  });
  const a = sharedPack(file), b = sharedPack({...file, url:'two'}), progress = [];
  const warm = a.receive();
  const play = a.receive(bytes => progress.push(bytes));
  await assert.rejects(b.receive(), /does not match/);
  assert.equal(await warm, await play);
  assert.equal(progress.at(-1), valid.length);
  const [first, second] = await Promise.all([a.receive(), b.receive()]);
  assert.equal(first, await warm);
  assert.deepEqual(first.get('geometry'), second.get('geometry'));
  assert.deepEqual(calls, [['one','default'], ['two','default'], ['two','reload'], ['two','default']]);
});

test('a previous session cannot invalidate a new transfer on a late failure', async t => {
  let send;
  const previous = new Promise(resolve => { send = resolve; });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => ++calls === 1 ? previous : new Response(valid));
  const transfer = sharedPack(file);
  const retiring = transfer.receive();
  transfer.release();
  const active = await transfer.receive();
  send(new Response(null, {status:404}));
  await assert.rejects(retiring, /HTTP 404/);
  assert.equal(await transfer.receive(), active);
  assert.equal(calls, 2);
});
