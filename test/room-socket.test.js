import assert from 'node:assert/strict';
import test from 'node:test';
import {createRoomMessageHandler, roomMessageLimit} from '../room-socket.js';

test('room transport forwards valid commands within its text and rate bounds', () => {
  let now = 0;
  const accepted = [], closed = [];
  const socket = {close: (code, reason) => closed.push({code, reason})};
  const receive = createRoomMessageHandler({receive: (from, data) => accepted.push([from, data])}, socket, () => now);
  receive('not JSON');
  receive(JSON.stringify({type: 'ping', time: 0}));
  assert.deepEqual(accepted, [[socket, {type: 'ping', time: 0}]]);
  for (let i = 0; i < 64; i++) receive('{}');
  assert.equal(closed[0].code, 1008);
  now = 1001;
  receive('{}');
  assert.equal(accepted.length, 65);
  receive(JSON.stringify('Ж'.repeat(roomMessageLimit / 2)));
  assert.equal(closed.at(-1).reason, 'message limit');
});
