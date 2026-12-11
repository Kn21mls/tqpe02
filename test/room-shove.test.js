import assert from 'node:assert/strict';
import test from 'node:test';
import {Vector3} from 'three';
import {createRoomHub} from '../room-hub.js';
import {createArenaRoomRules} from '../room-arena.js';
import {poseAirborne, poseDown} from '../room-snapshots.js';

const version = '3'.repeat(64);
const door = {key: 'hall', center: [2, 1, 0], min: [0, 0, -.02], max: [1, 2, .02],
  matrix: [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 2, 0, 0, 1]};

function roomHarness(mode) {
  const nodes = Array.from({length: 12}, (_, i) => ({position: new Vector3(.9, 0, i * 1.3)}));
  const arena = {nodes, taskNodes: [nodes[1], nodes[4], nodes[7]], hunterStart: nodes[8], contains: () => true};
  function hit(point, direction, range) {
    if (direction.y < -.9 && point.y <= range) return {point: new Vector3(point.x, 0, point.z)};
    const wall = (2 - point.x) / direction.x;
    return wall > 0 && wall < range ? {distance: wall} : null;
  }
  let now = 1000;
  const rooms = createRoomHub({mapVersion: version, modes: {[mode]: createArenaRoomRules(mode, arena, hit, {doors: [door]})},
    now: () => now});
  function join(code, ticket, supportsShove = true) {
    const frames = [];
    let seq = ticket ? 100 : 0;
    const socket = {readyState: 1, bufferedAmount: 0, send: raw => frames.push(JSON.parse(raw)), close() { this.readyState = 3; }};
    rooms.receive(socket, {type: 'enter', version, mode, code, ticket, shove: supportsShove, commandAcks: true});
    const welcome = frames.find(frame => frame.type === 'welcome');
    assert.ok(welcome);
    return {
      frames, socket, welcome,
      send(type, packet = {}) {
        const request = ++seq;
        rooms.receive(socket, {type, round: 1, ownerEpoch: welcome.ownerEpoch, ...packet, seq: request});
        return frames.findLast(frame => frame.type === 'command-ack' && frame.seq === request)?.accepted;
      },
      get peer() { return rooms.rooms.get(welcome.code).players.get(welcome.id); },
      get snapshot() { return frames.findLast(frame => frame.type === 'snapshot'); },
      get fall() { return frames.findLast(frame => frame.type === 'event' && frame.action === 'fall'); },
    };
  }
  const actor = join(), target = join(actor.welcome.code), ally = join(actor.welcome.code);
  const legacy = join(actor.welcome.code, undefined, false);
  const tick = (ms = 50) => { now += ms; rooms.tick(); };
  const begin = () => {
    assert.equal(actor.send('start', {round: 0}), true);
    for (const p of [actor, target, ally, legacy]) assert.equal(p.send('ready'), true);
    tick();
    assert.equal(actor.snapshot.game.phase, 'prep');
  };
  return {rooms, actor, target, ally, legacy, join, tick, begin};
}

const aim = (player, x, z, yaw = 0, dy = 0) => { player.peer.pose = [x, dy, z, yaw]; };
const request = (actor, victim) => actor.send('shove', {target: victim.welcome.id});

test('shove authority rejects non-Chaos, lobby, preparation and round-start protection', () => {
  for (const mode of ['chaos', 'seek', 'hunt']) {
    const {actor, target, tick, begin} = roomHarness(mode);
    aim(actor, .9, 0);
    aim(target, .9, -1);
    assert.equal(actor.send('shove', {round: 0, target: target.welcome.id}), false);
    begin();
    aim(actor, .9, 0);
    aim(target, .9, -1);
    assert.equal(request(actor, target), false);
    tick(mode === 'hunt' ? 29_000 : mode === 'seek' ? 15_100 : 3050);
    assert.equal(actor.snapshot.game.phase, 'round');
    assert.equal(actor.snapshot.game.shoveAvailable, undefined);
    assert.equal(request(actor, target), false);
    if (mode !== 'chaos') {
      tick(4010);
      assert.equal(actor.snapshot.game.shoveAvailable, undefined);
      assert.equal(request(actor, target), false);
    }
    assert.equal(target.fall, undefined);
  }
});

test('shove authority uses accepted facing, reach, support, LOS, team and opt-in, not supplied positions', () => {
  const {actor, target, ally, legacy, tick, begin} = roomHarness('chaos');
  begin();
  tick(3050); tick(4010);
  aim(actor, .9, 0);
  aim(ally, .9, -.8);
  aim(legacy, .9, -.7);
  aim(target, .9, 1.0); // behind
  assert.equal(request(actor, actor), false);
  assert.equal(request(actor, ally), false);
  assert.equal(request(actor, legacy), false);
  assert.equal(request(legacy, ally), false);
  assert.equal(request(actor, target), false);
  aim(target, .9, -1.75);
  assert.equal(request(actor, target), false);
  aim(target, .9, -1, 0, .45); // no support within accepted feet tolerance
  assert.equal(request(actor, target), false);
  aim(actor, 1, 0, -Math.PI / 2);
  aim(target, 2.2, 0); // within distance but behind the wall
  assert.equal(request(actor, target), false);
  aim(actor, .9, 0);
  aim(target, .9, -1);
  target.peer.body = poseAirborne;
  assert.equal(request(actor, target), false);
  target.peer.body = 0;
  tick();
  assert.equal(actor.snapshot.game.shoveAvailable, true);
  assert.deepEqual(actor.snapshot.game.shoveTargets, [target.welcome.id]);
  assert.equal(legacy.snapshot.game.shoveAvailable, undefined);
  assert.equal(actor.send('shove', {target: target.welcome.id, feet: [500, 500, 500], impulse: [900, 0, 900]}), true);
  const {feet, impulse, by, cause, from} = target.fall;
  assert.deepEqual(feet, [.9, 0, -1]);
  assert.deepEqual(impulse, [0, .52, -1.4]);
  assert.equal(cause, 'shove');
  assert.equal(from, target.welcome.id);
  assert.equal(by, actor.welcome.id);
  assert.deepEqual(actor.fall, target.fall, 'visible observers receive the same authority event');
});

test('shove drops held furniture, privately recovers a missed fall, and protects the next stand', () => {
  const {actor, target, ally, legacy, join, tick, begin} = roomHarness('chaos');
  begin();
  tick(3050); tick(4010);
  aim(actor, .9, 0);
  aim(ally, 1.2, .1);
  aim(target, .9, -1);
  const prop = 'chair_wood#shove-test';
  assert.equal(target.send('item', {action: 'grab', id: prop, pose: [.9, .45, -1, 0, 0, 0, 1]}), true);
  assert.equal(request(actor, target), true);

  const another = join(actor.welcome.code, legacy.welcome.ticket, true);
  aim(another, .9, -.7);
  assert.equal(request(actor, another), false, 'successful shove is throttled for the actor');
  assert.equal(request(ally, target), false, 'already down');

  // Replacing a live socket does not replay the room event: the new socket
  // can still begin the exact same local fall from its private snapshot.
  const reconnect = join(actor.welcome.code, target.welcome.ticket, true);
  tick(50);
  const {at, feet, yaw, impulse, by} = target.fall;
  assert.equal(reconnect.fall, undefined);
  assert.deepEqual(reconnect.snapshot.game.myShove, {at, feet, yaw, impulse, by});
  assert.equal(reconnect.snapshot.players.find(p => p.id === target.welcome.id).body, poseDown);
  assert.equal(ally.snapshot.game.myShove, undefined);
  assert.equal(ally.snapshot.game.items[0].owner, null, 'fall releases furniture');
  assert.equal(reconnect.send('stand', {pose: [.9, 0, -1, 0]}), false, 'downed briefly');
  tick(1_200);
  assert.equal(reconnect.send('stand', {pose: [.9, 0, -1, 0]}), true);
  assert.equal(request(ally, reconnect), false, 'another attacker cannot chain-shove a recovering player');
  tick(3_510);
  assert.equal(reconnect.snapshot.game.myShove, undefined);
  assert.equal(request(ally, reconnect), true, 'recovery immunity ends');
});

test('older replacement socket is not frozen by a fall it cannot render', () => {
  const {actor, target, join, tick, begin} = roomHarness('chaos');
  begin();
  tick(3050); tick(4010);
  aim(actor, .9, 0);
  aim(target, .9, -1);
  assert.equal(request(actor, target), true);

  const downgraded = join(actor.welcome.code, target.welcome.ticket, false);
  tick();
  const self = downgraded.snapshot.players.find(p => p.id === target.welcome.id);
  assert.equal(self.body, 0);
  assert.deepEqual(self.pose, [.9, 0, -1, 0]);
  assert.equal(downgraded.snapshot.game.myShove, undefined);
  assert.equal(actor.frames.findLast(f => f.action === 'stand').from, target.welcome.id);
});
