import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import plan from '../round-start.json' with {type:'json'};
import {canStartRound, receiveRound} from '../round-start.js';

test('only the pinned network map opens a round fast', () => {
  assert.equal(canStartRound(plan.geometry), true);
  assert.equal(canStartRound('0'.repeat(64)), false);
});

test('the lobby and the game follow one download, and a wrong file may be asked again', async t => {
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => { requests++; return new Response(gzipSync(Buffer.from('not the school'))); });
  const lobby = [], game = [];
  const both = await Promise.allSettled([receiveRound(bytes => lobby.push(bytes)), receiveRound(bytes => game.push(bytes))]);
  assert.deepEqual(both.map(({status}) => status), ['rejected', 'rejected']);
  assert.equal(requests, 2, 'one download with one uncached retry, not one per caller');
  assert.ok(lobby.length > 1 && game.length > 1, 'both see the progress');
  await assert.rejects(receiveRound());
  assert.equal(requests, 4);
});
