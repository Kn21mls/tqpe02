import assert from 'node:assert/strict';
import test from 'node:test';
import {createSeekProximity} from '../seek-proximity.js';

function fixture() {
  const peer = (id, pose) => ({id, socket: true, pose});
  const seeker = peer('s', [0, 0, 0]);
  const hider = peer('h', [8, 0, 0]);
  const guest = peer('spectator', [1, 0, 0]);
  const players = new Map([seeker, hider, guest].map(row => [row.id, row]));
  const room = {players, game: {phase: 'round', round: 1, hunter: 's',
    ready: new Set(['s', 'h']), caught: new Set(),
    roster: new Map([['s', {role: 'seeker'}], ['h', {role: 'hider'}]])}};
  return {room, seeker, hider, proximity: createSeekProximity()};
}

test('private seeker hint samples once per second and uses 8m entry and 9m exit', () => {
  const {room, hider, proximity} = fixture();
  const tick = (time, x) => { hider.pose[0] = x; proximity.tick(room, time, () => null); };
  const value = () => proximity.forPlayer(room, 's');
  tick(0, 8.5);
  assert.equal(value(), 0);
  tick(999, 8);
  assert.equal(value(), 0);
  tick(1000, 8);
  assert.equal(value(), 1);
  tick(2000, 9);
  assert.equal(value(), 1);
  tick(2999, 9.1);
  assert.equal(value(), 1);
  tick(3000, 9.1);
  assert.equal(value(), 0);
  tick(4000, 8.5);
  assert.equal(value(), 0);
  tick(5000, 8);
  assert.equal(value(), 1);
  assert.equal(proximity.forPlayer(room, 'h'), null);
  assert.equal(proximity.forPlayer(room, 'spectator'), null);
  assert.equal('nearby' in room.game, false);
});

test('other floors, caught and disconnected hiders do not count; a nearby cover does', () => {
  const {room, hider, proximity} = fixture();
  let cover;
  const tick = time => proximity.tick(room, time, () => cover);
  const value = () => proximity.forPlayer(room, 's');
  hider.pose = [1, 3.5, 0];
  tick(0);
  assert.equal(value(), 0);
  cover = {x: 1, y: 0, z: 0};
  tick(1000);
  assert.equal(value(), 1);
  room.game.caught.add('h');
  tick(2000);
  assert.equal(value(), 0);
  room.game.caught.clear();
  hider.socket = false;
  tick(3000);
  assert.equal(value(), 0);
  hider.socket = true;
  tick(4000);
  assert.equal(value(), 1);
  room.game.phase = 'final';
  assert.equal(value(), null);
  room.game.phase = 'prep';
  tick(4010);
  assert.equal(value(), null);
  room.game.phase = 'round';
  room.game.round++;
  cover = {x: 8.5, y: 0, z: 0};
  tick(4020);
  assert.equal(value(), 0);
});
