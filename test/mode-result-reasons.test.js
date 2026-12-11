import assert from 'node:assert/strict';
import test from 'node:test';
import {Vector3} from 'three';
import {gameCopy, lanResultTitle} from '../game-copy.js';
import {createArenaRoomRules} from '../room-arena.js';

function match(mode) {
  const nodes = Array.from({length: 3}, (_, i) => ({position: new Vector3(0, 0, i + 1)}));
  const arena = {nodes, hunterStart: {position: new Vector3(4, 0, 0)}, taskNodes: nodes, contains: () => true};
  const authority = createArenaRoomRules(mode, arena, () => null);
  const player = id => ({id, socket: true});
  const host = player('host'), guest = player('guest');
  const room = {game: authority.create(), owner: host.id, players: new Map([host, guest].map(peer => [peer.id, peer]))};
  assert.equal(authority.command(room, host, {type: 'start'}, 0), true);
  const ready = peer => assert.equal(authority.command(room, peer, {type: 'ready', round: 1}, 1), true);
  const prep = () => {
    ready(host); ready(guest);
    authority.tick(room, 1);
    assert.equal(room.game.phase, 'prep');
  };
  const snapshot = time => authority.snapshot(room, time);
  return {authority, room, host, guest, prep, ready, snapshot};
}

test('Hunt finale distinguishes deadline, fulfilled quota, and capture, and clears on rematch', () => {
  for (const expected of ['time', 'quota', 'all-caught']) {
    const {authority, room, host, guest, prep, snapshot} = match('hunt');
    prep();
    authority.tick(room, 10_001);
    assert.equal('resultReason' in snapshot(10_001), false);
    if (expected === 'quota') {
      for (const [index, node] of [1, 2, 3].entries()) {
        guest.pose = [0, 0, node, 0]; // simulate positions already accepted by the authority
        assert.equal(authority.command(room, guest, {type: 'panel', round: 1, index}, 10_100 + index * 250), true);
      }
    }
    if (expected === 'all-caught') guest.pose = [4.5, 0, 0, 0];
    const time = expected === 'time' ? 190_001 : 11_000;
    authority.tick(room, time);
    const final = snapshot(time);
    assert.equal(final.phase, 'final');
    assert.equal(final.winner, expected === 'quota' ? 'students' : 'monster');
    assert.equal(final.resultReason, expected);
    for (const player of [host, guest]) {
      const view = authority.snapshotFor(room, player, {game: final, serverTime: time, players: [host, guest]});
      assert.equal(view.game.resultReason, expected);
    }
    assert.equal(authority.command(room, host, {type: 'start'}, time + 1), true);
    assert.equal(snapshot(time + 1).round, 2);
    assert.equal('resultReason' in snapshot(time + 1), false);
  }
});

test('Seek and Chaos keep existing winners; abandoned start and loss of players differ', () => {
  const seek = match('seek');
  seek.prep();
  seek.authority.tick(seek.room, 15_001);
  seek.authority.tick(seek.room, 105_001);
  assert.equal(seek.snapshot(105_001).winner, 'students');
  assert.equal(seek.snapshot(105_001).resultReason, 'time');

  const chaos = match('chaos');
  chaos.prep();
  chaos.authority.tick(chaos.room, 3_001);
  chaos.authority.tick(chaos.room, 63_001);
  assert.equal(chaos.snapshot(63_001).winner, 'draw');
  assert.equal(chaos.snapshot(63_001).resultReason, 'time');

  const notReady = match('hunt');
  notReady.ready(notReady.host);
  notReady.authority.tick(notReady.room, 90_000);
  assert.equal(notReady.snapshot(90_000).winner, 'abandoned');
  assert.equal(notReady.snapshot(90_000).resultReason, 'not-ready');

  const disconnected = match('seek');
  disconnected.prep();
  disconnected.authority.removed(disconnected.room, disconnected.guest);
  assert.equal(disconnected.snapshot(5).winner, 'abandoned');
  assert.equal(disconnected.snapshot(5).resultReason, 'not-enough-players');
});

test('RU/EN results explain defeat, and Seek never displays Hunt objectives', () => {
  const {ru, en} = gameCopy;
  assert.match(lanResultTitle(ru, 'hunt', {winner: 'monster', resultReason: 'time'}), /Время вышло/);
  assert.match(lanResultTitle(en, 'hunt', {winner: 'monster', resultReason: 'all-caught'}), /caught everyone/);
  assert.equal(lanResultTitle(ru, 'seek', {winner: 'students', resultReason: 'time'}), 'Время вышло — прячущиеся победили');
  assert.equal(lanResultTitle(en, 'seek', {winner: 'students'}), 'The hiders win');
  assert.equal(lanResultTitle(ru, 'seek', {winner: 'monster'}), 'Ищущий победил');
  assert.equal(lanResultTitle(en, 'chaos', {winner: 'red', resultReason: 'time'}), 'Red wins');
  assert.match(lanResultTitle(en, 'hunt', {winner: 'abandoned', resultReason: 'not-ready'}), /loaded the school/);
  assert.equal(lanResultTitle(en, 'hunt', {winner: 'monster'}), 'The Hall Monitor wins');
});
