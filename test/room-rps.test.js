import assert from 'node:assert/strict';
import test from 'node:test';
import {Vector3} from 'three';
import {createArenaRoomRules} from '../room-arena.js';
import {createRoomHub} from '../room-hub.js';
import {compactSnapshots, createSnapshotReader} from '../room-snapshots.js';

function fixture(mode = 'chaos') {
  let clock = 1000;
  const version = '3'.repeat(64);
  const nodes = Array.from({length: 5}, (_, i) => ({position: new Vector3(i * 1.3, 0, 0)}));
  const hit = (point, direction, range) => direction.y === -1 && point.y <= range
    ? {point: new Vector3(point.x, 0, point.z)} : null;
  const arena = {nodes, taskNodes: nodes, hunterStart: nodes[0], contains: () => true};
  const hub = createRoomHub({mapVersion: version, now: () => clock,
    modes: {[mode]: createArenaRoomRules(mode, arena, hit)}});
  let code;

  function connect(compact = false) {
    let seq = 0, snapshot;
    const frames = [];
    const read = createSnapshotReader();
    const socket = {readyState: 1, bufferedAmount: 0, close() {},
      send(json) {
        const frame = JSON.parse(json);
        frames.push(frame);
        if (frame.type === 'snapshot') snapshot = read(frame);
      }};
    const send = data => hub.receive(socket, data);
    send({type: 'enter', mode, version, code, name: 'Player',
      commandAcks: true, ...(compact ? {format: compactSnapshots} : {})});
    const welcome = frames.find(f => f.type === 'welcome');
    assert.ok(welcome, 'room admission');
    code = welcome.code;
    return {
      id: welcome.id, frames,
      get game() { return snapshot?.game; },
      pose() { send({type: 'pose', pose: snapshot.game.lobbySpawn}); },
      command(type, data = {}) {
        send({type, round: snapshot.game.round, ownerEpoch: snapshot.ownerEpoch, seq: ++seq, ...data});
        return frames.findLast(f => f.type === 'command-ack')?.accepted;
      },
      rps(action, data = {}) { return this.command('rps', {action, ...data}); },
      drop() { hub.drop(socket); },
    };
  }

  const tick = (elapsed = 50) => { clock += elapsed; hub.tick(); };
  function prepare(...peers) { tick(1000); for (const p of peers) p.pose(); tick(1000); }
  return {hub, connect, prepare, tick, get game() { return hub.rooms.get(code).game; },
    checkpoint: () => hub.checkpoint(code)};
}

test('RPS locks both choices before private reveal, across compact and full room snapshots', () => {
  const f = fixture();
  const a = f.connect(), b = f.connect(true), observer = f.connect();
  f.prepare(a, b, observer);
  assert.equal(a.game.rpsAvailable, true);
  assert.equal(a.rps('invite', {target: a.id}), false);
  assert.equal(a.rps('invite', {target: b.id}), true);
  assert.equal(observer.rps('invite', {target: b.id}), false);
  f.tick();
  assert.equal(observer.game.rps, undefined);
  const match = b.game.rps.id;
  assert.equal(b.game.rps.incoming, true);
  assert.equal(a.rps('accept', {match}), false);
  assert.equal(b.rps('accept', {match: 'stale'}), false);
  assert.equal(b.rps('accept', {match}), true);
  f.tick();
  assert.equal(a.rps('pick', {match, choice: 'rock'}), true);
  assert.equal(a.rps('pick', {match, choice: 'paper'}), false);
  assert.equal(observer.rps('pick', {match, choice: 'paper'}), false);
  f.tick();
  assert.deepEqual(b.game.rps, {id: match, opponent: a.id, incoming: true, stage: 'choose', locked: false, opponentLocked: true});
  assert.equal(JSON.stringify([a.frames, b.frames, observer.frames]).includes('"rock"'), false);
  const checkpoint = JSON.stringify(f.checkpoint(), (_key, value) =>
    value instanceof Map || value instanceof Set ? [...value] : value);
  assert.equal(checkpoint.includes(match), false, 'no duel or choices in recovery data');
  assert.equal(b.rps('pick', {match, choice: 'scissors'}), true);
  f.tick();
  assert.equal(a.game.rps.result, 'win');
  assert.equal(b.game.rps.result, 'lose');
  assert.equal(b.game.rps.opponentChoice, 'rock');
  assert.equal(observer.game.rps, undefined);
  assert.equal(JSON.stringify(observer.frames).includes('"rock"'), false);
  f.tick(9000);
  assert.equal(a.game.rps, undefined);
});

const outcomes = [
  ['rock', 'rock', 'tie', 'tie'],
  ['rock', 'paper', 'lose', 'win'],
  ['rock', 'scissors', 'win', 'lose'],
  ['paper', 'rock', 'win', 'lose'],
  ['paper', 'paper', 'tie', 'tie'],
  ['paper', 'scissors', 'lose', 'win'],
  ['scissors', 'rock', 'lose', 'win'],
  ['scissors', 'paper', 'win', 'lose'],
  ['scissors', 'scissors', 'tie', 'tie'],
];

test('RPS resolves all nine pairs from both player perspectives', async t => {
  for (const [aPick, bPick, aResult, bResult] of outcomes) {
    await t.test(`${aPick} versus ${bPick}`, () => {
      const f = fixture();
      const a = f.connect(), b = f.connect(true);
      f.prepare(a, b);
      assert.equal(a.rps('invite', {target: b.id}), true);
      f.tick();
      const match = b.game.rps.id;
      assert.equal(b.rps('accept', {match}), true);
      // Lock the invitee first to ensure the result follows seat identity, not arrival order.
      assert.equal(b.rps('pick', {match, choice: bPick}), true);
      assert.equal(a.rps('pick', {match, choice: aPick}), true);
      f.tick();
      for (const [player, selfChoice, opponentChoice, result] of [
        [a, aPick, bPick, aResult], [b, bPick, aPick, bResult],
      ]) {
        const view = player.game.rps;
        assert.equal(view.id, match);
        assert.deepEqual([view.stage, view.selfChoice, view.opponentChoice, view.result],
          ['result', selfChoice, opponentChoice, result]);
      }
    });
  }
});

test('RPS choice expiry discards an unrevealed lock and releases both seats', () => {
  const f = fixture('seek');
  const a = f.connect(), b = f.connect(true);
  f.prepare(a, b);
  assert.equal(a.rps('invite', {target: b.id}), true);
  f.tick();
  const expired = b.game.rps.id;
  assert.equal(b.rps('accept', {match: expired}), true);
  f.tick(19_000);
  assert.equal(a.rps('pick', {match: expired, choice: 'rock'}), true);
  f.tick(500);
  assert.equal(a.game.rps.locked, true);
  assert.equal(b.game.rps.opponentLocked, true);
  assert.equal(b.game.rps.opponentChoice, undefined);
  assert.equal(b.rps('invite', {target: a.id}), false, 'both seats are occupied before the deadline');
  f.tick(500);
  assert.equal(a.game.rps, undefined);
  assert.equal(b.game.rps, undefined);
  assert.equal(b.rps('pick', {match: expired, choice: 'paper'}), false);
  assert.equal(b.rps('invite', {target: a.id}), true);
  f.tick();
  const rematch = a.game.rps.id;
  assert.notEqual(rematch, expired);
  assert.equal(a.rps('accept', {match: rematch}), true);
  f.tick();
  for (const peer of [a, b]) {
    const view = peer.game.rps;
    assert.equal(view.stage, 'choose');
    assert.equal(view.locked, false);
    assert.equal(view.opponentLocked, false);
    assert.equal(view.opponentChoice, undefined);
  }
  assert.equal(JSON.stringify([a.frames, b.frames]).includes('"rock"'), false,
    'the abandoned choice is never revealed');
});

test('decline, invite cooldown, expiry, disconnect and game start clear duel state', () => {
  const f = fixture('seek');
  const a = f.connect(), b = f.connect(), c = f.connect();
  f.prepare(a, b, c);
  assert.equal(a.rps('invite', {target: b.id}), true);
  f.tick();
  assert.equal(b.rps('decline', {match: b.game.rps.id}), true);
  assert.equal(a.rps('invite', {target: b.id}), false, 'fresh decline cannot be spammed');
  f.tick(5000);
  assert.equal(a.rps('invite', {target: b.id}), true);
  f.tick(21_000);
  assert.equal(a.game.rps, undefined);
  assert.equal(a.rps('invite', {target: b.id}), true);
  b.drop();
  f.tick();
  assert.equal(a.game.rps, undefined);
  f.tick(5000);
  assert.equal(a.rps('invite', {target: c.id}), true);
  assert.equal(a.command('start'), true);
  f.tick();
  assert.equal(a.game.rps, undefined);
  assert.equal(a.game.rpsAvailable, undefined);
});

test('Hunt does not enable the lobby game', () => {
  const f = fixture('hunt');
  const a = f.connect(), b = f.connect();
  f.tick();
  assert.equal(a.game.rpsAvailable, undefined);
  assert.equal(a.rps('invite', {target: b.id}), false);
});
