import assert from 'node:assert/strict';
import test from 'node:test';
import {Vector3} from 'three';
import {compactSnapshots, createSnapshotReader, poseAirborne, poseCrouched, poseDown} from '../room-snapshots.js';
import {createModeAudioFeedback} from '../mode-audio-feedback.js';
import {createRoomHub, reconnectGrace, roomCapacity} from '../room-hub.js';
import {createArenaRoomRules} from '../room-arena.js';
import {createSchoolInteractions} from '../room-school.js';
import {createFreeRoomRules} from '../room-free.js';
import {cancelSchoolWarmup, takeWarmSchoolGeometry, warmSchoolGeometry} from '../school-map.js';

const version = '3'.repeat(64);

function setup(mode, rules) {
  let clock = 1000;
  const hub = createRoomHub({mapVersion: version, modes: {[mode]: rules}, now: () => clock});
  function peer(code, ticket, custom = {}) {
    const frames = [];
    const socket = {
      readyState: 1, bufferedAmount: 0,
      send: payload => frames.push(JSON.parse(payload)),
      close() { this.readyState = 3; }
    };
    const send = (type, data) => hub.receive(socket, {type, ...data});
    send('enter', {mode, version, code, ticket, name: 'Игрок', ...custom});
    return {
      socket, send, frames, welcome: frames.find(frame => frame.type === 'welcome'),
      get snapshot() { return frames.findLast(frame => frame.type === 'snapshot'); },
      lose() { socket.close(); hub.drop(socket); },
    };
  }
  return {
    peer, hub,
    advance(ms) { clock += ms; },
    tick(ms = 50) { clock += ms; hub.tick(); },
  };
}

function arenaContext(mode, layout, divider = true) {
  const nodes = Array.from({length: 12}, (_, i) => ({position: new Vector3(0, 0, i * 1.3)}));
  const arena = {
    nodes, hunterStart: {position: new Vector3(4, 0, 0)},
    taskNodes: [nodes[1], nodes[4], nodes[7]], contains: (x, z) => Math.abs(x) < 20 && Math.abs(z) < 20,
  };
  // A wall at x=2 divides the starting positions. Use the same ray contract as the map.
  function hit(point, direction, range) {
    if (direction.y === -1 && point.y <= range) return {point: new Vector3(point.x, 0, point.z)};
    const wall = (2 - point.x) / direction.x;
    return divider && wall > 0 && wall < range ? {distance: wall} : null;
  }
  return setup(mode, createArenaRoomRules(mode, arena, hit, layout));
}

function begin(context, ownerOptions, guestOptions = ownerOptions) {
  const owner = context.peer(undefined, undefined, ownerOptions);
  const guest = context.peer(owner.welcome.code, undefined, guestOptions);
  guest.send('start');
  context.tick();
  assert.equal(owner.snapshot.game.phase, 'wait');
  owner.send('start');
  context.tick();
  assert.equal(owner.snapshot.game.phase, 'loading');
  assert.equal(context.peer(owner.welcome.code).frames[0].error, 'room-in-progress');
  for (const player of [owner, guest]) player.send('ready', {round: 1});
  context.tick();
  assert.equal(owner.snapshot.game.phase, 'prep');
  return [owner, guest];
}

test('authoritative Chaos snapshots cue the credited team and the actual result only', () => {
  const server = arenaContext('chaos');
  const peers = begin(server);
  const trackers = peers.map(() => createModeAudioFeedback());
  const heard = () => peers.map((peer, i) => trackers[i].update(peer.snapshot, peer.welcome.id));
  const tick = (ms = 50) => { server.tick(ms); return heard(); };
  heard();
  for (let i = 0; i < 3; i++) assert.deepEqual(tick(1001), [undefined, undefined]);
  assert.equal(peers[0].snapshot.game.phase, 'round');

  const red = peers.findIndex(peer => peer.snapshot.game.team === 'red');
  peers[red].send('panel', {round: 1, index: 0});
  const cues = tick();
  assert.equal(peers[0].snapshot.game.red, 1);
  assert.equal(cues[red], 'chaos-score');
  assert.equal(cues[1 - red], undefined);
  assert.deepEqual(heard(), [undefined, undefined]);

  for (let i = 0; i < 59; i++) assert.deepEqual(tick(1000), [undefined, undefined]);
  assert.deepEqual(tick(1000), ['round-end', 'round-end']);
  assert.equal(peers[0].snapshot.game.winner, 'red');
  assert.deepEqual(heard(), [undefined, undefined]);
});

test('authoritative Seek snapshots cue release for seeker while preserving the actual hidden pose', () => {
  const server = arenaContext('seek');
  const [seeker, hider] = begin(server);
  const peers = [seeker, hider];
  const trackers = peers.map(() => createModeAudioFeedback());
  const heard = () => peers.map((peer, i) => trackers[i].update(peer.snapshot, peer.welcome.id));
  assert.equal(seeker.snapshot.game.role, 'seeker');
  assert.equal(hider.snapshot.game.role, 'hider');
  assert.deepEqual(heard(), [undefined, undefined]);
  for (let i = 0; i < 14; i++) {
    server.tick(1000);
    assert.deepEqual(heard(), [undefined, undefined]);
  }
  server.tick(1000);
  assert.equal(seeker.snapshot.game.phase, 'round');
  assert.equal(seeker.snapshot.players.find(peer => peer.id === hider.welcome.id).pose, null);
  assert.deepEqual(heard(), ['seek-start', undefined]);
  assert.deepEqual(heard(), [undefined, undefined]);
});

test('12 players can join, migrate lobby ownership and recover their own session', () => {
  const context = setup('free', createFreeRoomRules(new Map()));
  const host = context.peer();
  const {code, ticket, id} = host.welcome;
  const guests = Array.from({length: roomCapacity - 1}, () => context.peer(code));
  const guest = guests[0];
  assert.equal(context.peer(code).frames[0].error, 'room-full');
  assert.equal(context.peer(code, undefined, {version: '4'.repeat(64)}).frames[0].error, 'room-version');
  context.tick();
  assert.equal(host.snapshot.players.length, roomCapacity);
  assert.equal(JSON.stringify(guest.snapshot).includes(ticket), false);
  host.lose();
  context.tick();
  assert.equal(guest.snapshot.owner, guest.welcome.id);
  const returned = context.peer(code, ticket);
  assert.equal(returned.welcome.id, id);
  assert.equal(returned.welcome.mode, 'free');
  returned.lose();
  context.tick(reconnectGrace);
  assert.equal(context.peer(code, ticket).frames[0].error, 'room-unavailable');
});

test('expired reconnect slots and empty rooms are released even between ticks', () => {
  const context = arenaContext('hunt');
  const host = context.peer();
  const {code, ticket} = host.welcome;
  const guest = context.peer(code);

  host.lose();
  context.advance(reconnectGrace);
  assert.equal(context.peer(code, ticket).frames[0].error, 'room-unavailable');
  const replacement = context.peer(code);
  assert.ok(replacement.welcome);
  guest.send('leave');
  replacement.send('leave');
  assert.equal(context.hub.rooms.has(code), false);

  const empty = context.peer();
  empty.lose();
  context.advance(reconnectGrace);
  assert.equal(context.peer(empty.welcome.code).frames[0].error, 'room-unavailable');
  assert.equal(context.hub.rooms.size, 0);
});

test('a replacement socket keeps the same slot and late close cannot displace it', () => {
  const context = arenaContext('hunt');
  const host = context.peer();
  const guest = context.peer(host.welcome.code);
  const replacement = context.peer(host.welcome.code, host.welcome.ticket);
  context.hub.drop(host.socket);
  context.tick();
  assert.equal(context.hub.hasClient(replacement.socket), true);
  assert.equal(replacement.welcome.ownerEpoch, host.welcome.ownerEpoch);
  assert.equal(guest.snapshot.owner, replacement.welcome.id);
  assert.equal(guest.snapshot.players.length, 2);
  replacement.send('start');
  context.tick();
  assert.equal(guest.snapshot.game.phase, 'loading');
});

test('ownership transfers across loading, an active round and results without replaying a start', () => {
  const context = arenaContext('chaos');
  const host = context.peer(undefined, undefined, {ownerEpoch: true});
  const code = host.welcome.code;
  const guest = context.peer(code, undefined, {ownerEpoch: true});
  const command = peer => ({ownerEpoch: peer.snapshot.ownerEpoch, round: peer.snapshot.game.round});
  context.tick();
  const oldStart = command(host);
  host.send('start', oldStart);
  host.send('ready', {round: 1});
  host.lose();
  context.tick();
  const successorEpoch = guest.snapshot.ownerEpoch;
  assert.equal(guest.snapshot.owner, guest.welcome.id);
  assert.equal(successorEpoch, oldStart.ownerEpoch + 1);
  assert.equal(guest.snapshot.game.phase, 'loading');

  context.advance(5000);
  const returned = context.peer(code, host.welcome.ticket, {ownerEpoch: true});
  assert.equal(returned.welcome.ownerEpoch, successorEpoch);
  guest.send('ready', {round: 1});
  context.tick();
  context.tick(3010);
  guest.send('panel', {round: 1, index: 0});
  context.tick();
  const beforeLoss = returned.snapshot;
  assert.equal(beforeLoss.game.red, 1);
  const guestPose = guest.snapshot.players.find(peer => peer.id === guest.welcome.id).pose;
  guest.lose();
  context.tick(15000);
  assert.equal(returned.snapshot.owner, returned.welcome.id);
  assert.equal(returned.snapshot.ownerEpoch, successorEpoch + 1);
  assert.equal(returned.snapshot.game.phase, 'round');
  assert.equal(returned.snapshot.game.seconds, beforeLoss.game.seconds - 15);

  const runner = context.peer(code, guest.welcome.ticket, {ownerEpoch: true});
  context.tick();
  assert.equal(runner.snapshot.game.team, 'red');
  assert.equal(runner.snapshot.game.red, 1);
  assert.deepEqual(runner.snapshot.players.find(peer => peer.id === runner.welcome.id).pose, guestPose);
  context.tick(60000);
  assert.equal(runner.snapshot.game.winner, 'red');
  returned.send('start', oldStart);
  assert.equal(returned.frames.at(-1).error, 'room-action');
  returned.send('start', {...command(returned), ownerEpoch: oldStart.ownerEpoch});
  assert.equal(returned.frames.at(-1).error, 'room-action');
  returned.send('start', {...command(returned), round: 0});
  assert.equal(returned.frames.at(-1).error, 'room-action');

  returned.send('leave');
  const late = context.peer(code);
  context.tick();
  assert.equal(runner.snapshot.owner, runner.welcome.id);
  assert.equal(runner.snapshot.ownerEpoch, successorEpoch + 2);
  assert.equal(runner.snapshot.game.winner, 'red');
  runner.send('start', command(runner));
  context.tick();
  assert.equal(late.snapshot.game.phase, 'loading');
  assert.equal(late.snapshot.game.round, 2);
});

test('losing the last opponent abandons the round without awarding a capture', () => {
  for (const mode of ['hunt', 'seek', 'chaos']) {
    const context = arenaContext(mode);
    const [host, guest] = begin(context);
    context.tick(15_100);
    assert.equal(host.snapshot.game.phase, 'round');
    guest.lose();
    context.tick(reconnectGrace - 1);
    assert.equal(host.snapshot.game.phase, 'round');
    context.tick(1);
    assert.equal(host.snapshot.game.phase, 'final');
    assert.equal(host.snapshot.game.winner, 'abandoned');
    assert.deepEqual(host.snapshot.game.caught, []);
  }
});

test('compact snapshots refresh the roster after a slow connection catches up', () => {
  const {peer, tick} = setup('free', createFreeRoomRules(new Map()));
  const host = peer();
  const {code} = host.welcome;
  const guest = peer(code, undefined, {name: 'Наблюдатель', format: compactSnapshots});
  const read = createSnapshotReader();
  tick();
  const first = guest.snapshot;
  assert.equal(first.format, compactSnapshots);
  assert.equal(read(first).players[1].name, 'Наблюдатель');
  host.send('pose', {pose: [1, 2, 3, 0]});
  tick();
  assert.equal(guest.snapshot.roster, undefined);
  assert.deepEqual(read(guest.snapshot).players[0].pose, [1, 2, 3, 0]);
  assert.equal(host.snapshot.players[1].name, 'Наблюдатель');

  guest.socket.bufferedAmount = 8192;
  const third = peer(code);
  const tickBefore = guest.snapshot.tick;
  tick();
  assert.equal(guest.snapshot.tick, tickBefore);
  guest.socket.bufferedAmount = 0;
  tick();
  assert.equal(read(guest.snapshot).players[2].id, third.welcome.id);
  assert.equal(guest.snapshot.roster.length, 3);

  guest.lose();
  const returned = peer(code, guest.welcome.ticket, {format: compactSnapshots});
  tick();
  assert.equal(createSnapshotReader()(returned.snapshot).players[1].name, 'Наблюдатель');
});

test('optional posture follows accepted poses in both snapshot formats', () => {
  const context = setup('free', createFreeRoomRules(new Map()));
  const host = context.peer();
  const guest = context.peer(host.welcome.code, undefined, {format: compactSnapshots});
  const read = createSnapshotReader();
  const player = snapshot => snapshot.players.find(({id}) => id === host.welcome.id);
  host.send('pose', {pose: [1, 2, 3, 0], body: poseCrouched});
  context.tick();
  assert.equal(player(host.snapshot).body, poseCrouched);
  assert.equal(player(read(guest.snapshot)).body, poseCrouched);
  host.send('pose', {pose: [1, 2, 3], body: poseAirborne});
  context.tick();
  assert.equal(player(read(guest.snapshot)).body, poseCrouched);
  host.send('pose', {pose: [1, 2, 3, 0], body: 8});
  context.tick();
  assert.equal(player(read(guest.snapshot)).body, undefined);
});

test('Free Play shares doors, throws and emotes with other guests', () => {
  const doors = new Map([[{}, {getWorldPosition: point => point.set(0, 0, 0)}]]);
  const {peer, tick} = setup('free', createFreeRoomRules(doors));
  const host = peer();
  const guest = peer(host.welcome.code);
  host.send('pose', {pose: [0, 0, 1, 0]});
  host.send('door', {key: '0:0:0'});
  host.send('plane', {direction: [1, 0, 0], eye: 1.52});
  host.send('emote', {emote: 'wave'});
  tick();
  assert.ok(guest.snapshot.game.open.includes('0:0:0'));
  const late = peer(host.welcome.code);
  tick();
  assert.deepEqual(late.snapshot.game, guest.snapshot.game);
  assert.deepEqual(guest.frames.filter(frame => frame.type === 'event').map(frame => frame.action), ['plane', 'emote']);
  guest.send('pose', {pose: [300, 0, 200, 0]});
  guest.send('door', {key: '0:0:0'});
  tick();
  assert.deepEqual(late.snapshot.game.open, ['0:0:0']);
});

test('Hunt waits for readiness, shares objectives, advances results and rotates the monster', () => {
  const context = arenaContext('hunt');
  const [host, guest] = begin(context);
  assert.equal(host.snapshot.game.role, 'monitor');
  assert.equal(guest.snapshot.game.role, 'student');
  host.send('panel', {round: 1, index: 0});
  assert.equal(host.frames.at(-1).error, 'room-action');
  context.tick(10_010);
  guest.send('panel', {round: 1, index: 0});
  context.tick();
  assert.deepEqual(host.snapshot.game.done, [0]);
  assert.equal(host.snapshot.game.quota, 3);
  context.tick(180_010);
  assert.equal(host.snapshot.game.winner, 'monster');
  host.send('start');
  context.tick();
  assert.equal(guest.snapshot.game.role, 'monitor');
  assert.equal(host.snapshot.game.round, 2);
});

test('Hunt requires the complete switch sequence from the updated client', () => {
  const context = arenaContext('hunt');
  const host = context.peer();
  const guest = context.peer(host.welcome.code, undefined, {panelRepair: true});
  host.send('start');
  for (const peer of [host, guest]) peer.send('ready', {round: 1});
  context.tick();
  context.tick(10_010);
  guest.send('panel', {round: 1, index: 0, switches: [1, 2, 3]});
  assert.equal(guest.frames.at(-1).error, 'room-action');
  context.tick(250);
  assert.deepEqual(host.snapshot.game.done, []);
  guest.send('panel', {round: 1, index: 0, switches: [1, 3, 2]});
  context.tick();
  assert.deepEqual(host.snapshot.game.done, [0]);
});

test('a slow guest keeps their slot when reconnecting during the loading phase', () => {
  const context = arenaContext('hunt');
  const host = context.peer();
  const {code} = host.welcome;
  const guest = context.peer(code);
  host.send('start');
  context.tick();
  host.send('ready', {round: 1});
  guest.lose();
  context.tick(5000);
  assert.equal(host.snapshot.game.phase, 'loading');

  const returned = context.peer(code, guest.welcome.ticket);
  context.tick(55_000);
  assert.equal(returned.welcome.id, guest.welcome.id);
  assert.equal(host.snapshot.game.phase, 'loading');
  returned.send('ready', {round: 1});
  context.tick();
  assert.equal(host.snapshot.game.phase, 'prep');
  assert.equal(returned.snapshot.game.role, 'student');
});

test('Hide and Seek keeps hiders behind the wall private and only reports their nearby count', () => {
  const context = arenaContext('seek');
  const [host, guest] = begin(context);
  const guestId = guest.welcome.id;
  assert.equal(host.snapshot.players.find(player => player.id === guestId).pose, null);
  assert.equal(host.snapshot.game.role, 'seeker');
  assert.equal(host.snapshot.game.nearby, null);
  context.tick(15_010);
  assert.equal(host.snapshot.game.nearby, 1);
  guest.send('pose', {pose: guest.snapshot.players.find(player => player.id === guestId).pose, body: poseCrouched});
  context.tick();
  assert.equal(guest.snapshot.players.find(player => player.id === guestId).body, poseCrouched);
  const hidden = host.snapshot.players.find(player => player.id === guestId);
  assert.equal(hidden.pose, null);
  assert.equal(hidden.body, undefined);
  assert.equal(guest.snapshot.game.nearby, null);
  assert.equal(guest.snapshot.game.role, 'hider');
  context.tick(90_010);
  assert.equal(guest.snapshot.game.phase, 'final');
  assert.equal(guest.snapshot.game.winner, 'students');
});

test('Seek gives a newcomer their first turn before rotating back to an experienced player', () => {
  const context = arenaContext('seek');
  const owner = context.peer();
  const code = owner.welcome.code;
  const guest = context.peer(code);
  const final = (peers, round, seeker) => {
    owner.send('start');
    context.tick();
    assert.equal(owner.snapshot.game.phase, 'loading');
    assert.equal(owner.snapshot.game.hunter, seeker.welcome.id);
    for (const player of peers) player.send('ready', {round});
    context.tick();
    context.tick(20_000);
    assert.equal(owner.snapshot.game.phase, 'round');
    context.tick(100_000);
    assert.equal(owner.snapshot.game.phase, 'final');
  };
  final([owner, guest], 1, owner);
  final([owner, guest], 2, guest);
  final([owner, guest], 3, owner);
  const newcomer = context.peer(code);
  final([owner, guest, newcomer], 4, newcomer);
  final([owner, guest, newcomer], 5, guest);
  final([owner, guest, newcomer], 6, newcomer);
  assert.equal(JSON.stringify(owner.snapshot).includes('seekTurns'), false);
});

test('Seek keeps counts when a client reconnects and never charges an aborted loading phase', () => {
  const context = arenaContext('seek');
  const [owner, guest] = begin(context);
  const code = owner.welcome.code;
  const player = id => context.hub.checkpoint(code).players.find(record => record.id === id);
  context.tick(20_000);
  assert.equal(player(owner.welcome.id).seekTurns, 1);
  context.tick(100_000);

  owner.send('start');
  context.tick();
  assert.equal(owner.snapshot.game.hunter, guest.welcome.id);
  owner.send('ready', {round: 2});
  context.tick(90_000);
  assert.equal(owner.snapshot.game.phase, 'final');
  assert.equal(owner.snapshot.game.resultReason, 'not-ready');
  assert.equal(player(guest.welcome.id).seekTurns, undefined);

  guest.lose();
  const recovered = context.peer(code, guest.welcome.ticket);
  assert.equal(recovered.welcome.id, guest.welcome.id);
  owner.send('start');
  context.tick();
  assert.equal(owner.snapshot.game.hunter, recovered.welcome.id);
  for (const peer of [owner, recovered]) peer.send('ready', {round: 3});
  context.tick();
  context.tick(20_000);
  assert.equal(player(guest.welcome.id).seekTurns, 1);
  const checkpoint = context.hub.checkpoint(code);
  const restored = arenaContext('seek');
  restored.tick(checkpoint.savedAt - 1000 + 500);
  assert.equal(restored.hub.restore(checkpoint), true);
  const restoredGuest = restored.peer(code, guest.welcome.ticket);
  restored.peer(code, owner.welcome.ticket);
  restored.tick();
  assert.equal(restoredGuest.snapshot.game.role, 'seeker');
  assert.equal(restored.hub.checkpoint(code).players.find(record => record.id === guest.welcome.id).seekTurns, 1);
});

test('a locker contributes to the seeker count without exposing its permanent occupancy', () => {
  const locker = {id: 'locker:private', entry: [0, 1.62, 1.3], threshold: [0, 1.15, 1.6]};
  const context = arenaContext('seek', {covers: [locker], doors: []}, false);
  const [seeker, hider] = begin(context);
  hider.send('cover-enter', {round: 1, key: locker.id});
  context.tick();
  assert.equal(hider.snapshot.game.myCover, locker.id);
  assert.equal(seeker.snapshot.game.nearby, null);
  context.tick(15_020);
  assert.equal(seeker.snapshot.game.nearby, 1);
  const hidden = seeker.snapshot.players.find(peer => peer.id === hider.welcome.id);
  assert.equal(hidden.pose, null);
  assert.equal(hidden.body, undefined);
  assert.equal(seeker.snapshot.game.busyCovers, undefined);
  assert.equal(seeker.snapshot.game.coverMotions, undefined);
  assert.equal(JSON.stringify(seeker.snapshot).includes(locker.id), false);
  assert.equal(hider.snapshot.game.nearby, null);
  hider.lose();
  context.tick(1_000);
  assert.equal(seeker.snapshot.game.nearby, 0);
});

test('waiting in school keeps gameplay idle and reserves each locker for one player', () => {
  const locker = {id: 'locker:a', entry: [0, 1.62, .65], threshold: [0, 1.15, .94]};
  // Put the positive door check within reach but clear of the second lobby spawn.
  const door = {key: 'hall', center: [0, 1, 2.35], matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 2.35, 1],
    min: [-.4, 0, -.04], max: [.4, 2, .04]};
  const context = arenaContext('chaos', {covers: [locker], doors: [door]});
  const host = context.peer();
  context.tick();
  assert.equal(host.snapshot.game.phase, 'wait');
  assert.equal(host.snapshot.game.seconds, 0);
  assert.equal(host.snapshot.game.role, undefined);
  host.send('start', {round: 0});
  assert.equal(host.frames.at(-1).error, 'room-action');

  const other = context.peer(host.welcome.code);
  context.tick();
  host.send('pose', {pose: host.snapshot.game.lobbySpawn});
  other.send('pose', {pose: other.snapshot.game.lobbySpawn});
  host.send('cover-enter', {round: 0, key: locker.id});
  other.send('cover-enter', {round: 0, key: locker.id});
  assert.equal(other.frames.at(-1).error, 'room-action');
  context.tick();
  assert.equal(host.snapshot.game.myCover, locker.id);
  assert.deepEqual(other.snapshot.game.busyCovers, [locker.id]);
  assert.equal(other.snapshot.players.find(({id}) => id === host.welcome.id).pose, null);

  context.advance(130);
  other.send('door', {round: 0, key: door.key, side: -1});
  context.tick(150);
  assert.deepEqual(host.snapshot.game.doorsOpen, [[door.key, -1]]);
  host.send('cover-leave', {round: 0, key: locker.id, feet: [0, 0, .58]});
  context.tick();
  assert.equal(host.snapshot.game.myCover, null);
  assert.equal(other.snapshot.game.busyCovers, undefined);
  host.send('start', {round: 0});
  context.tick();
  assert.equal(host.snapshot.game.phase, 'loading');
  assert.deepEqual(host.snapshot.game.doorsOpen, []);
  assert.equal(host.snapshot.game.myCover, null);
});

test('room visibility follows the server-open door leaf instead of the closed map surface', () => {
  const door = {key: 'hall', center: [.5, 1, 0], matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    min: [0, 0, -.02], max: [1, 2, .02]};
  function closedMap(origin, direction, range) {
    const distance = -origin.z / direction.z;
    if (!(distance > .01 && distance < range)) return null;
    const point = origin.clone().addScaledVector(direction, distance);
    return point.x >= 0 && point.x <= 1 ? {point, distance} : null;
  }
  const room = createSchoolInteractions({doors: [door]}, closedMap);
  const game = {};
  const player = {id: 'host', pose: [.4, 0, -.8, 0]};
  const from = new Vector3(.4, .8, -1), to = new Vector3(.4, .8, 1);
  assert.equal(room.visible(game, from, to), false);
  assert.equal(room.command(game, player, {type: 'door', key: door.key, side: 1}, 200, true), true);
  assert.equal(room.visible(game, from, to), true);
  assert.equal(room.visible(game, new Vector3(-.4, .8, -.65), new Vector3(.4, .8, -.65)), false);
});

test('School Chaos scores a nearby panel and enforces its shared cooldown', () => {
  const context = arenaContext('chaos');
  const [host, guest] = begin(context);
  context.tick(3_010);
  const claim = {round: 1, index: 0};
  guest.send('panel', claim);
  context.tick();
  host.send('panel', claim);
  context.tick();
  assert.deepEqual([guest.snapshot.game.blue, guest.snapshot.game.red], [0, 1]);
  context.tick(5_010);
  host.send('panel', claim);
  context.tick();
  assert.deepEqual([guest.snapshot.game.blue, guest.snapshot.game.red], [1, 1]);
  context.tick(60_000);
  assert.equal(host.snapshot.game.winner, 'draw');
});

test('the tour reuses the room map download and abandons unused warmups', async t => {
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const geometry = {url: 'maps/school-test.glb', bytes: bytes.length};
  const network = t.mock.method(globalThis, 'fetch', async () => new Response(bytes));
  t.after(cancelSchoolWarmup);

  warmSchoolGeometry(geometry);
  warmSchoolGeometry(geometry);
  const progress = [];
  const buffer = await takeWarmSchoolGeometry(geometry, value => progress.push(value));
  assert.deepEqual(new Uint8Array(buffer), bytes);
  assert.equal(network.mock.callCount(), 1);
  assert.equal(progress.at(-1), 1);
  assert.equal(takeWarmSchoolGeometry(geometry, () => {}), null);

  warmSchoolGeometry(geometry);
  const {signal} = network.mock.calls[1].arguments[1];
  cancelSchoolWarmup();
  assert.equal(signal.aborted, true);
  assert.equal(takeWarmSchoolGeometry(geometry, () => {}), null);

  warmSchoolGeometry({...geometry, bytes: bytes.length + 1});
  assert.equal(await takeWarmSchoolGeometry(geometry, () => {}), null);
});

test('a replacement authority restores players, map pin, active round and scores within grace', () => {
  const original = arenaContext('chaos');
  const [host, guest] = begin(original);
  original.tick(3001);
  assert.equal(host.snapshot.game.phase, 'round');
  const room = original.hub.rooms.get(host.welcome.code);
  room.game.blue = 4;
  room.game.red = 2;
  const checkpoint = original.hub.checkpoint(room.code);
  assert.equal(checkpoint.players.some(player => 'socket' in player), false);
  const restored = arenaContext('chaos');
  restored.tick(checkpoint.savedAt - 1000 + 500);
  assert.equal(restored.hub.restore({...checkpoint, version: '0'.repeat(64)}), false);
  assert.equal(restored.hub.restore(checkpoint), true);
  const returned = restored.peer(room.code, guest.welcome.ticket);
  assert.equal(returned.welcome.id, guest.welcome.id);
  const owner = restored.peer(room.code, host.welcome.ticket);
  restored.tick();
  assert.equal(owner.snapshot.game.phase, 'round');
  assert.equal(owner.snapshot.game.team, 'blue');
  assert.equal(returned.snapshot.game.team, 'red');
  assert.equal(returned.snapshot.game.blue, 4);
  assert.equal(owner.snapshot.game.red, 2);
  assert.equal(owner.snapshot.owner, guest.welcome.id);
  assert.ok(owner.snapshot.tick > checkpoint.tick);

  const expired = arenaContext('chaos');
  expired.tick(checkpoint.savedAt - 1000 + reconnectGrace);
  assert.equal(expired.hub.restore(checkpoint), false);
});

for (const cover of [
  {id: 'locker:restore', entry: [0, 1.62, 0], threshold: [0, 1.15, .55]},
  {id: 'under:wood_desk#restore', prop: 'wood_desk#restore', entry: [0, 1.62, 0], threshold: [0, .48, .55]},
]) {
  test('expired restored seat releases ' + cover.id + ' without a new animation', () => {
    const layout = {covers: [cover]};
    const before = arenaContext('chaos', layout);
    const holder = before.peer(), other = before.peer(holder.welcome.code);
    const {code} = holder.welcome;
    const original = before.hub.rooms.get(code);
    for (const player of original.players.values()) player.pose = [0, 0, 0, 0];
    holder.send('cover-enter', {key: cover.id, round: 0});
    before.tick();
    assert.equal(holder.snapshot.game.myCover, cover.id);

    // Save an occupied room before a transport disconnect handler can clear it.
    const checkpoint = before.hub.checkpoint(code);
    const recovered = arenaContext('chaos', layout);
    recovered.tick(checkpoint.savedAt - 1000 + 500);
    assert.equal(recovered.hub.restore(checkpoint), true);
    const guest = recovered.peer(code, other.welcome.ticket, {format: compactSnapshots});
    assert.equal(guest.welcome.id, other.welcome.id);
    const room = recovered.hub.rooms.get(code);
    assert.equal(room.game.school.occupants.get(cover.id), holder.welcome.id);

    recovered.tick(reconnectGrace);
    assert.equal(room.players.has(holder.welcome.id), false);
    assert.equal(room.game.school.occupants.has(cover.id), false);
    assert.equal(room.game.school.hiding.has(holder.welcome.id), false);
    assert.equal(room.game.school.motions.has(cover.id), false);

    // Another player can use the same physical cover after the old seat expires.
    guest.send('cover-enter', {key: cover.id, round: 0});
    recovered.tick();
    assert.equal(room.game.school.occupants.get(cover.id), guest.welcome.id);
    assert.equal(room.game.school.hiding.get(guest.welcome.id), cover.id);
    if (cover.prop) {
      guest.send('cover-leave', {key: cover.id, feet: [0, 0, -.6], round: 0});
      recovered.tick(250);
      guest.send('item', {action: 'grab', id: cover.prop, pose: [0, .4, .55, 0, 0, 0, 1], round: 0});
      recovered.tick();
      assert.equal(room.game.items.get(cover.prop).owner, guest.welcome.id);
    }
  });
}

test('sequenced room commands apply once across reconnect and reject an old round', () => {
  let applied = 0;
  const context = setup('hunt', {
    create: () => ({round: 1, phase: 'round'}),
    joinAllowed: () => true,
    command(room, player) { assert.equal(player.name, 'Игрок'); applied++; return true; },
    snapshot: ({game}) => game,
  });
  const owner = context.peer(undefined, undefined, {commandAcks: true});
  assert.equal(owner.welcome.commandAcks, true);
  owner.send('panel', {round: 1, seq: 1});
  owner.lose();
  const returning = context.peer(owner.welcome.code, owner.welcome.ticket, {commandAcks: true});
  returning.send('panel', {round: 1, seq: 1});
  assert.deepEqual(returning.frames.at(-1), {type: 'command-ack', round: 1, seq: 1, accepted: true});
  returning.send('panel', {round: 0, seq: 2});
  assert.equal(returning.frames.at(-1).accepted, false);
  assert.equal(applied, 1);
});

test('a server rejects a locker exit under a low obstruction and keeps the slot occupied', () => {
  const room = createSchoolInteractions({covers: [
    {id: 'locker:test', entry: [0, 1.62, 0], threshold: [0, 1, 1]},
  ]}, (position, direction) => {
    if (direction.y === -1) return {point: new Vector3(position.x, 0, position.z)};
    if (direction.y === 1 && position.z < -.3) return {distance: .6};
    return null;
  });
  const game = {};
  const player = {id: 'a', pose: [0, 0, -.1, 0]};
  assert.equal(room.command(game, player, {type: 'cover-enter', key: 'locker:test'}, 1000, true), true);
  const leave = feet => room.command(game, player, {type: 'cover-leave', key: 'locker:test', feet}, 2000, true);
  assert.equal(leave([0, 0, -.65]), false);
  assert.equal(room.ownCover(game, player.id), 'locker:test');
  assert.equal(leave([0, 0, -.06]), true);
  assert.equal(room.ownCover(game, player.id), undefined);
});

test('the Hall Monitor can catch from a locker only after seeing the student enter', () => {
  for (const witnessed of [false, true]) {
    const id = 'locker:school';
    const context = arenaContext('hunt', {covers: [{id, entry: [4, 1.62, 3], threshold: [4, 1.25, 3.6]}]});
    const [host, guest] = begin(context);
    context.tick(20_000);
    const room = [...context.hub.rooms.values()][0];
    const hunter = room.players.get(host.welcome.id);
    const student = room.players.get(guest.welcome.id);
    assert.equal(host.snapshot.game.role, 'monitor');
    hunter.pose = [4, 0, 0, witnessed ? Math.PI : 0];
    hunter.poseAt = guest.snapshot.serverTime;
    student.pose = [4, 0, 3, 0];
    guest.send('cover-enter', {key: id, round: 1});
    context.tick();
    assert.equal(guest.snapshot.game.myCover, id);
    assert.equal(guest.snapshot.game.caught.length, 0);

    hunter.pose = [4, 0, 2.35, Math.PI];
    context.tick(1000);
    if (witnessed) {
      assert.deepEqual(guest.snapshot.game.caught, [student.id]);
      assert.equal(guest.snapshot.game.myCover, null);
      assert.equal(guest.snapshot.game.capture.cover, id);
      assert.equal(host.snapshot.game.capture, undefined);
      assert.ok(Number.isFinite(host.snapshot.game.attackAt));
      assert.equal(guest.snapshot.game.attackAt, undefined);
      assert.equal(guest.snapshot.game.winner, 'monster');
      context.tick(1600);
      assert.equal(guest.snapshot.game.capture, undefined);
    } else {
      assert.deepEqual(guest.snapshot.game.caught, []);
      assert.equal(guest.snapshot.game.myCover, id);
      assert.equal(guest.snapshot.game.capture, undefined);
    }
  }
});

test('Seek sends fall and stand poses only to recipients entitled to see the hider', () => {
  const context = arenaContext('seek');
  let [seeker, hider] = begin(context);
  const room = context.hub.rooms.get(seeker.welcome.code);
  const hiderId = hider.welcome.id;
  const hiderPose = [0, 0, 1.3, 0];
  const player = room.players.get(hiderId);
  player.pose = hiderPose.slice();
  const events = peer => peer.frames.filter(f => f.type === 'event' && f.from === hiderId && ['fall', 'stand'].includes(f.action));
  const view = peer => peer.snapshot.players.find(p => p.id === hiderId);
  const fall = () => hider.send('fall', {round: 1, yaw: 0});
  const raise = () => hider.send('stand', {round: 1, pose: hiderPose});

  // Prep is private even if the seeker happens to be on the same side.
  room.players.get(seeker.welcome.id).pose = [0, 0, 0, 0];
  fall();
  context.tick();
  assert.equal(view(seeker).pose, null);
  assert.equal(view(hider).body, poseDown);
  assert.deepEqual(events(seeker), []);
  assert.equal(events(hider).at(-1).action, 'fall');
  context.tick(1300);
  raise();
  context.tick();
  assert.deepEqual(events(seeker), []);
  assert.equal(events(hider).at(-1).action, 'stand');

  context.tick(15_010);
  assert.equal(seeker.snapshot.game.phase, 'round');
  const seekerId = seeker.welcome.id;
  room.players.get(seekerId).pose = [4, 0, 1.3, 0]; // behind the test wall x=2
  fall();
  context.tick();
  assert.equal(view(seeker).pose, null);
  assert.deepEqual(events(seeker), []);
  // The same seeker reconnects while the hider is down. Neither the first
  // fresh snapshot nor the later stand event should disclose that hider.
  const {code, ticket} = seeker.welcome;
  seeker.lose();
  seeker = context.peer(code, ticket);
  context.tick(1300);
  assert.equal(seeker.welcome.id, seekerId);
  assert.equal(view(seeker).pose, null);
  raise();
  context.tick();
  assert.deepEqual(events(seeker), []);
  assert.equal(view(seeker).body, undefined);

  context.tick(500);
  room.players.get(seekerId).pose = [0, 0, 0, 0];
  fall();
  context.tick();
  assert.deepEqual(view(seeker).pose, hiderPose);
  assert.equal(view(seeker).body, poseDown);
  assert.deepEqual(events(seeker).at(-1).feet, hiderPose.slice(0, 3));
  context.tick(1300);
  raise();
  context.tick();
  assert.deepEqual(events(seeker).map(f => f.action), ['fall', 'stand']);
  assert.deepEqual(events(seeker).at(-1).pose, hiderPose);
  assert.equal(view(seeker).body, 0);
});

test('the room freezes a fallen player and accepts only a clear stand nearby', () => {
  const context = arenaContext('chaos');
  const [host, guest] = begin(context);
  const room = [...context.hub.rooms.values()][0];
  const player = room.players.get(guest.welcome.id);
  const time = guest.snapshot.serverTime;
  player.pose = [0, 0, 3, 0];
  player.poseAt = time;

  assert.equal(room.rules.command(room, player, {type: 'fall', round: 1, yaw: 0}, time), true);
  assert.equal(room.rules.acceptPose(room, player, [0, 0, 3.2, 0], time + 100), false,
    'position updates stop while the body is down');
  assert.equal(room.rules.command(room, player, {type: 'stand', round: 1, pose: [0, 0, 3, 0]}, time + 500), false,
    'a tumble cannot be cancelled before it settles');
  assert.equal(room.rules.command(room, player, {type: 'stand', round: 1, pose: [15, 0, 3, 0]}, time + 1300), false,
    'a player cannot teleport far from where they fell');
  context.tick(2200);
  const peer = host.snapshot.players.find(item => item.id === guest.welcome.id);
  assert.equal(peer.body, poseDown, 'a missed stand does not make other clients render a frozen player upright');
  assert.equal(host.snapshot.game.myFall, null, 'no other player fall is disclosed as private self recovery');
  assert.deepEqual(guest.snapshot.game.myFall, {at: time, feet: [0, 0, 3], yaw: 0});

  assert.equal(room.rules.command(room, player, {type: 'stand', round: 1, pose: [.2, 0, 3.2, .5]}, time + 2300), true);
  assert.deepEqual(player.pose.slice(0, 3), [.2, 0, 3.2]);
  context.tick();
  assert.equal(guest.snapshot.game.myFall, null, 'the canonical stand clears private fall state');
  assert.equal(host.snapshot.players.find(item => item.id === guest.welcome.id).body, 0);
  assert.equal(room.rules.acceptPose(room, player, [.2, 0, 3.2, .5], time + 2400), false,
    'chaos still has no movement during preparation');
});

test('fallen players release props and cannot interact until the authority accepts recovery', () => {
  for (const mode of ['chaos', 'seek']) {
    // The positive recovery check needs a clear 1.5 m swing, not a leaf through both players.
    const door = {key: 'hall', center: [.75, 1, 2.1],
      matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 2.1, 1],
      min: [0, 0, -.02], max: [1.5, 2, .02]};
    const cover = {id: 'locker:test', entry: [0, 1.62, 0], threshold: [0, 1, .7]};
    const context = arenaContext(mode, {doors: [door], covers: [cover]});
    const owner = context.peer(undefined, undefined, {commandAcks: true});
    const guest = context.peer(owner.welcome.code, undefined, {commandAcks: true});
    context.tick();
    const room = context.hub.rooms.get(owner.welcome.code);
    for (const player of room.players.values()) player.pose = [0, 0, 0, 0];

    const id = 'chair_wood#test';
    const grab = {action: 'grab', id, pose: [0, .4, -1.2, 0, 0, 0, 1]};
    let seq = 0;
    function command(peer, type, data) {
      const request = ++seq;
      peer.send(type, {...data, round: 0, seq: request});
      return peer.frames.findLast(frame => frame.type === 'command-ack' && frame.seq === request)?.accepted;
    }

    assert.equal(command(owner, 'item', grab), true);
    assert.equal(command(owner, 'fall', {yaw: 0}), true);
    context.tick();
    assert.equal(guest.snapshot.game.items[0].owner, null, mode);
    assert.equal(command(owner, 'stand', {pose: [0, 0, 0, 0]}), false, 'too early');
    assert.equal(command(owner, 'item', grab), false, 'cannot reacquire a prop while down');
    assert.equal(command(owner, 'door', {key: door.key, side: 1}), false, 'cannot toggle the door while down');
    assert.equal(command(owner, 'cover-enter', {key: cover.id}), false, 'cannot hide while down');
    assert.equal(command(guest, 'item', grab), true, 'other players can take the released prop');

    context.tick(3000);
    assert.equal(command(owner, 'door', {key: door.key, side: 1}), false, 'elapsed animation does not authorize new actions');
    assert.equal(command(owner, 'stand', {pose: [0, 0, 0, 0]}), true);
    assert.equal(command(owner, 'door', {key: door.key, side: 1}), true, 'accepted recovery restores interactions');
    context.tick();
    assert.deepEqual(guest.snapshot.game.doorsOpen, [[door.key, 1]]);
    assert.equal(guest.snapshot.game.items[0].owner, guest.welcome.id);
  }
});

test('an occupied desk cannot be grabbed, and a moved desk cannot be entered', () => {
  const prop = 'wood_desk#test';
  const id = 'under:' + prop;
  const context = arenaContext('chaos', {covers: [{id, prop, entry: [0, 1.62, 0], threshold: [0, .48, .55]}]});
  const host = context.peer(), guest = context.peer(host.welcome.code);
  context.tick();
  const room = [...context.hub.rooms.values()][0];
  for (const player of room.players.values()) player.pose = [0, 0, 0, 0];
  host.send('cover-enter', {key: id, round: 0});
  guest.send('item', {action: 'grab', id: prop, pose: [0, .4, .55, 0, 0, 0, 1], round: 0});
  context.tick();
  assert.equal(host.snapshot.game.myCover, id);
  assert.equal(room.game.items?.has(prop) ?? false, false);
  host.lose();
  context.tick(250);
  guest.send('item', {action: 'grab', id: prop, pose: [0, .4, .55, 0, 0, 0, 1], round: 0});
  guest.send('cover-enter', {key: id, round: 0});
  context.tick();
  assert.equal(guest.snapshot.game.items[0].owner, guest.welcome.id);
  assert.equal(guest.snapshot.game.myCover, null);
});

test('a barricade of furniture keeps a door shut on the side it would swing into', () => {
  const door = {key: 'hall', center: [.5, 1, 0], matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    min: [0, 0, -.02], max: [1, 2, .02]};
  const room = createSchoolInteractions({doors: [door]}, () => null);
  const player = {id: 'host', pose: [.4, 0, -.8, 0]};
  const game = {items: new Map([['desk_laminate_001#abc', {id: 'desk_laminate_001#abc', state: 'idle', p: [.5, .4, -.85]}]])};
  const open = (side, time) => room.command(game, player, {type: 'door', key: door.key, side}, time, true);
  assert.equal(open(1, 200), false, 'the desk stands where the leaf swings');
  assert.deepEqual(room.snapshot(game).doorsOpen, []);
  assert.equal(open(-1, 400), true, 'the other side is clear');
  assert.equal(open(-1, 600), true, 'closing a door is never refused');
  game.items.get('desk_laminate_001#abc').state = 'held';
  assert.equal(open(1, 800), true, 'a carried desk moves with its player and does not barricade');
  game.items.clear();
  assert.equal(room.command(game, player, {type: 'door', key: door.key, side: 1}, 1000, true), true);
});

test('Chaos rematch runs separate team checkpoints in order through physical panel reach', () => {
  const ctx = arenaContext('chaos');
  const [host, guest] = begin(ctx);
  ctx.tick(3010);
  assert.equal(guest.snapshot.game.chaosCheckpoint, undefined);
  guest.send('panel', {round: 1, index: 0});
  ctx.tick(50);
  assert.equal(guest.snapshot.game.red, 1);
  ctx.tick(60_000);
  assert.equal(host.snapshot.game.winner, 'red');
  host.send('start', {round: 1});
  for (const peer of [host, guest]) peer.send('ready', {round: 2});
  ctx.tick(50);
  ctx.tick(3010);
  const press = (peer, index) => {
    ctx.advance(250);
    peer.send('panel', {round: 2, index});
    ctx.tick(50);
  };
  assert.equal(guest.snapshot.game.chaosCheckpoint, 0);
  assert.deepEqual(guest.snapshot.game.done, [1, 2]);
  press(guest, 0);
  press(guest, 0);
  press(guest, 1); // correct sequence, but still too far away
  assert.equal(guest.snapshot.game.red, 1);
  assert.equal(guest.snapshot.game.chaosCheckpoint, 1);
  assert.equal(host.snapshot.game.chaosCheckpoint, 0);
  assert.deepEqual(host.snapshot.game.done, [1, 2]);
  press(host, 0);
  assert.equal(host.snapshot.game.blue, 1); // no shared recharge lock
  for (const z of [2.1, 2.9, 3.7, 4.5, 5.2]) {
    ctx.advance(130);
    guest.send('pose', {pose: [0, 0, z, 0]});
  }
  press(guest, 1);
  assert.equal(host.snapshot.game.red, 2);
  assert.deepEqual(guest.snapshot.game.done, [0, 1]);
  ctx.tick(60_000);
  assert.equal(host.snapshot.game.winner, 'red');
  host.send('start', {round: 2});
  ctx.tick();
  assert.equal(host.snapshot.game.chaosCheckpoint, undefined);
  assert.equal(host.snapshot.game.red, 0);
});

test('Chaos delivery moves only real team crates and awards one point for placement, not panels or theft', () => {
  const ctx = arenaContext('chaos', undefined, false);
  const host = ctx.peer(undefined, undefined, {chaosDelivery: true});
  const guest = ctx.peer(host.welcome.code, undefined, {chaosDelivery: true});
  const start = (round) => {
    host.send('start');
    for (const peer of [host, guest]) peer.send('ready', {round});
    ctx.tick(50);
    ctx.tick(3010);
  };
  start(1);
  assert.equal(host.snapshot.game.chaosDelivery, undefined);
  ctx.tick(60_000);
  start(2);
  assert.equal(host.snapshot.game.chaosCheckpoint, 0);
  ctx.tick(60_000);
  start(3);
  assert.equal(host.snapshot.game.chaosDelivery, 2);
  const crates = host.snapshot.game.items.filter(x => x.id.startsWith('chaos-crate:'));
  assert.deepEqual(crates.map(x => x.id), ['chaos-crate:blue', 'chaos-crate:red']);
  const blue = crates[0], red = crates[1];
  const command = (peer, action, id, pose, options = {}) => peer.send('item', {
    round: 3, action, id, pose: [...pose, 0,0,0,1], ...options,
  });
  command(host,'grab','chaos-crate:forged',blue.p);
  assert.equal(host.frames.at(-1).error,'room-action');
  command(host,'grab',blue.id,blue.p);
  command(host,'drop',blue.id,[0,.4,9.1]); // refused teleport
  assert.equal(host.frames.at(-1).error,'room-action');
  ctx.advance(300);
  command(host,'grab',blue.id,blue.p);
  command(guest,'drop',blue.id,[0,.4,1.5]); // not owner's crate
  assert.equal(guest.frames.at(-1).error,'room-action');
  for(let z=.7; z<=8.4; z+=.7){
    ctx.advance(250);
    host.send('pose',{pose:[0,0,z,0]});
    command(host,'hold',blue.id,[0,.45,Math.max(blue.p[2],z+.35)]);
  }
  ctx.advance(240);
  host.send('pose',{pose:[0,0,8.9,0]});
  host.send('panel',{round:3,index:2}); // ordinary panel cannot score
  assert.equal(host.frames.at(-1).error,'room-action');
  command(host,'drop',blue.id,[0,.4,9.1]);
  command(host,'drop',blue.id,[0,.4,9.1]); // duplicate cannot score
  assert.equal(host.frames.at(-1).error,'room-action');
  ctx.tick();
  assert.equal(guest.snapshot.game.blue,1);
  assert.equal(guest.snapshot.game.red,0);
  assert.deepEqual(host.snapshot.game.items.find(x=>x.id===blue.id)?.p,blue.p);
  assert.deepEqual(host.snapshot.game.items.find(x=>x.id===red.id)?.p,red.p);
  ctx.tick(60_000);
  assert.equal(host.snapshot.game.winner,'blue');
});

test('Wave 8 retains Grip2 for a new guest but never assigns delivery to a legacy room', () => {
  for (const hasModernGuest of [false, true]) {
    const ctx = arenaContext('chaos', undefined, false);
    const host = ctx.peer(undefined, undefined, {grip2:true, chaosDelivery:true});
    const guest = ctx.peer(host.welcome.code, undefined, hasModernGuest ? {grip2:true, chaosDelivery:true} : {});
    for (let round = 1; round <= 3; round++) {
      host.send('start');
      for (const peer of [host, guest]) peer.send('ready', {round});
      ctx.tick(50);
      ctx.tick(3010);
      assert.equal(host.snapshot.game.phase, 'round');
      assert.equal(host.snapshot.game.grip2, true);
      assert.equal(guest.snapshot.game.grip2, hasModernGuest ? true : undefined);
      for (const peer of [host, guest]) {
        const crateIds = (peer.snapshot.game.items ?? []).map(item => item.id).filter(id => id.startsWith('chaos-crate:'));
        const delivery = hasModernGuest && round === 3;
        assert.equal(Number.isInteger(peer.snapshot.game.chaosDelivery), delivery);
        assert.deepEqual(crateIds, delivery ? ['chaos-crate:blue', 'chaos-crate:red'] : []);
      }
      ctx.tick(60_000);
    }
  }
});

test('Chaos keeps a delivery rejoin playable across browser versions without invalidating the ticket', () => {
  const ctx = arenaContext('chaos', undefined, false);
  const host = ctx.peer(undefined, undefined, {chaosDelivery:true});
  const {code} = host.welcome;
  const guest = ctx.peer(code, undefined, {chaosDelivery:true});
  const {ticket, id} = guest.welcome;
  for (const round of [1, 2]) {
    host.send('start');
    for (const peer of [host, guest]) peer.send('ready', {round});
    ctx.tick();
    ctx.tick(3010);
    ctx.tick(60_000);
  }

  host.send('start');
  ctx.tick();
  assert.equal(host.snapshot.game.phase, 'loading');
  assert.equal(Number.isInteger(host.snapshot.game.chaosDelivery), true);
  const unsupported = ctx.peer(code, ticket);
  assert.equal(unsupported.frames[0].error, 'room-in-progress');
  assert.equal(guest.socket.readyState, 1); // Reject before replacing a good connection.

  for (const peer of [host, guest]) peer.send('ready', {round:3});
  ctx.tick();
  ctx.tick(3010);
  guest.lose();
  const incompatible = ctx.peer(code, ticket);
  assert.equal(incompatible.welcome, undefined);
  assert.equal(incompatible.frames[0].error, 'room-in-progress');
  const rejoined = ctx.peer(code, ticket, {chaosDelivery:true});
  assert.equal(rejoined.welcome.id, id);
  ctx.tick(500);
  assert.equal(rejoined.snapshot.game.phase, 'round');
  assert.equal(Number.isInteger(rejoined.snapshot.game.chaosDelivery), true);

  ctx.tick(60_000);
  const legacy = ctx.peer(code, ticket);
  assert.equal(legacy.welcome.id, id, 'a legacy client can return at results');
  host.send('start');
  for (const peer of [host, legacy]) peer.send('ready', {round:4});
  ctx.tick();
  ctx.tick(3010);
  assert.equal(legacy.snapshot.game.phase, 'round');
  assert.equal(legacy.snapshot.game.chaosDelivery, undefined);
});

test('Seek withholds item event and snapshot updates behind the wall even when the hider can see their item', () => {
  const ctx = arenaContext('seek');
  const [seeker,hider] = begin(ctx);
  const key = 'bench_fixture';
  const pose = [0,.8,1.3,0,0,0,1];
  const change = (action, p = pose) => hider.send('item',{action,id:key,pose:p,round:1});
  const events = peer => peer.frames.filter(frame => frame.type === 'event' && frame.action === 'item' && frame.id===key);
  const records = peer => peer.snapshot.game.items?.filter(item => item.id===key) ?? [];
  change('grab');
  ctx.tick(50);
  assert.equal(events(hider).length,1);
  assert.equal(records(hider).length,1);
  assert.equal(events(seeker).length,0);
  assert.equal(records(seeker).length,0);
  ctx.tick(15_050);
  change('hold',[.2,.9,1.4,0,0,0,1]);
  ctx.tick();
  assert.equal(records(hider)[0].owner,hider.welcome.id);
  assert.equal(events(seeker).length,0);
  assert.equal(records(seeker).length,0);
  change('drop',[.2,.5,1.4,0,0,0,1]);
  ctx.tick();
  assert.equal(records(hider)[0].owner,null);
  assert.equal(events(seeker).length,0);
  assert.equal(records(seeker).length,0);
  // Set up authorized visibility while remaining outside catch distance.
  const room = ctx.hub.rooms.get(seeker.welcome.code);
  room.players.get(seeker.welcome.id).pose = [0,0,-1.8,Math.PI];
  change('grab');
  ctx.tick();
  assert.equal(events(seeker).length,1);
  assert.equal(records(seeker)[0].id,key);
  change('drop');
  ctx.tick();
  assert.equal(events(seeker).length,2);
  assert.equal(records(seeker)[0].owner,null);
});

test('Seek entering confirmed cover releases ownership and no seeker sees hidden grip data', () => {
  const locker = {id:'locker:private', entry:[0,1.62,1.3], threshold:[0,1.15,1.6]};
  const ctx = arenaContext('seek',{covers:[locker],doors:[]});
  const [seeker,hider] = begin(ctx);
  hider.send('item',{action:'grab',id:'bench_fixture',pose:[0,.6,1.55,0,0,0,1],round:1});
  ctx.tick();
  assert.equal(hider.snapshot.game.items[0].owner,hider.welcome.id);
  hider.send('cover-enter',{key:locker.id,round:1});
  ctx.tick(15_050);
  assert.equal(hider.snapshot.game.myCover,locker.id);
  assert.equal(hider.snapshot.game.items[0].owner,null);
  assert.deepEqual(seeker.snapshot.game.items,[]);
  assert.equal(seeker.snapshot.players.find(p=>p.id===hider.welcome.id).pose,null);
});

test('Seek conceals hider entry and exit animations from the seeker', () => {
  const locker = {id:'locker:private', entry:[0,1.62,1.3], threshold:[0,1.15,1.6]};
  const ctx = arenaContext('seek', {covers:[locker],doors:[]}, false);
  const [seeker,hider] = begin(ctx);
  hider.send('cover-enter',{key:locker.id,round:1});
  ctx.tick();
  assert.equal(hider.snapshot.game.myCover,locker.id);
  assert.equal(hider.snapshot.game.coverMotions?.[0]?.[0],locker.id);
  assert.equal(seeker.snapshot.game.coverMotions,undefined);
  assert.equal(seeker.snapshot.game.busyCovers,undefined);
  ctx.tick(15_050);
  hider.send('cover-leave',{key:locker.id,feet:[0,0,.6],round:1});
  ctx.tick();
  assert.equal(hider.snapshot.game.myCover,null);
  assert.equal(hider.snapshot.game.coverMotions?.[0]?.[0],locker.id);
  assert.equal(seeker.snapshot.game.coverMotions,undefined);
});

test('Seek hider can arm one delayed anonymous knock at a nearby map node', () => {
  const ctx = arenaContext('seek', undefined, false);
  const [seeker, hider] = begin(ctx,{seekTools:true});
  const events = peer => peer.frames.filter(frame => frame.type === 'event' && frame.action === 'seek-decoy');
  hider.send('seek-decoy', {round: 1});
  assert.equal(hider.frames.at(-1).error, 'room-action'); // prep
  ctx.tick(15_050);
  const pose = hider.snapshot.players.find(peer => peer.id === hider.welcome.id).pose;
  assert.equal(hider.snapshot.game.seekDecoy, true);
  assert.equal(seeker.snapshot.game.seekDecoy, undefined);
  seeker.send('seek-decoy', {round: 1});
  assert.equal(seeker.frames.at(-1).error, 'room-action');
  hider.send('pose', {pose: [...pose.slice(0, 3), Math.PI]}); // aim along +Z
  hider.send('seek-decoy', {round: 1, position: [99, 99, 99]});
  hider.send('seek-decoy', {round: 1});
  assert.equal(hider.frames.at(-1).error, 'room-action');
  ctx.tick(2990);
  assert.equal(events(seeker).length, 0);
  assert.equal(hider.snapshot.game.seekDecoy, false);
  assert.equal(seeker.snapshot.game.seekDecoys, undefined);
  assert.equal(hider.snapshot.game.seekKnockSeconds,1);
  assert.equal(seeker.snapshot.game.seekKnockSeconds,undefined);
  ctx.tick(20);
  assert.equal(events(seeker).length, 1);
  assert.equal(events(hider).length, 0);
  const [{position, ...event}] = events(seeker);
  assert.deepEqual(event, {type: 'event', action: 'seek-decoy', round: 1});
  assert.ok(position[2] > pose[2] + 2.5 && position[2] < pose[2] + 5.5);
  ctx.tick(500);
  assert.equal(events(seeker).length, 1);
});

test('Seek sends a bent knock as a near-side acoustic proxy to the seeker only', () => {
  for (const closeBeforePlayback of [false, true]) {
    const node = (x, z) => ({position: new Vector3(x, 0, z), links: []});
    const west = node(-1, 0), left = node(-1, 1.2), right = node(1, 1.2), east = node(1, -2.8);
    const nodes = [west, east, left, right];
    for (const [a,b] of [[west,left], [left,right], [right,east]]) {
      a.links.push(b);
      b.links.push(a);
    }
    let closed = false;
    const arena = {nodes, hunterStart: west, taskNodes: nodes.slice(0, 3), contains: () => true,
      nearestNode: point => nodes.reduce((best, value) =>
        best.position.distanceToSquared(point) < value.position.distanceToSquared(point) ? best : value)};
    const hit = (point, direction, range) => {
      if (direction.y === -1 && point.y <= range) return {point: new Vector3(point.x, 0, point.z)};
      const wall = -point.x / direction.x;
      return wall > 0 && wall < range && (closed || point.z + direction.z * wall < .9) ? {distance: wall} : null;
    };
    const ctx = setup('seek', createArenaRoomRules('seek', arena, hit));
    const [seeker,hider] = begin(ctx, {seekTools:true});
    ctx.tick(15_050);
    const room = ctx.hub.rooms.get(seeker.welcome.code);
    room.players.get(seeker.welcome.id).pose = [-1, 0, 0, 0];
    room.players.get(hider.welcome.id).pose = [1, 0, -2.8, Math.PI];
    hider.send('seek-decoy', {round: 1});
    ctx.tick();
    assert.equal(hider.snapshot.game.seekDecoy, false);
    assert.deepEqual(room.game.seekDecoys.get(hider.welcome.id).source, [1,.35,1.2]);
    closed = closeBeforePlayback;
    ctx.tick(2950);
    const event = seeker.frames.find(frame => frame.action === 'seek-decoy');
    if (closed) assert.equal(event, undefined);
    else assert.deepEqual(event, {
      type: 'event', action: 'seek-decoy', round: 1, position: [-1,.8,1.2], strength: .625,
    });
    assert.equal(hider.frames.some(frame => frame.action === 'seek-decoy'), false);
  }
});

test('Seek checks authored cover only after a reachable, aimed inspection by the seeker', () => {
  const occupied = {id: 'locker:private', entry: [0,1.62,1.3], threshold: [0,1.15,1.6]};
  const empty = {id: 'locker:empty', entry: [0,1.62,2.1], threshold: [0,1.15,2.4]};
  const ctx = arenaContext('seek', {covers: [occupied, empty], doors: []}, false);
  const [seeker, hider] = begin(ctx,{seekTools:true});
  const inspect = (player, key) => player.send('seek-inspect', {round: 1, key});
  const result = peer => peer.frames.findLast(frame => frame.type === 'event' && frame.action === 'seek-inspect');
  hider.send('cover-enter', {round: 1, key: occupied.id});
  ctx.tick(15_050);
  inspect(seeker, occupied.id);
  assert.equal(seeker.frames.at(-1).error, 'room-action');
  assert.equal(seeker.snapshot.game.busyCovers, undefined);
  assert.equal(seeker.snapshot.players.find(p => p.id === hider.welcome.id).pose, null);
  inspect(hider, empty.id);
  assert.equal(hider.frames.at(-1).error, 'room-action');
  for (const x of [3,2,1,0]) {
    ctx.advance(210);
    seeker.send('pose', {pose: [x,0,.5,Math.PI]});
  }
  ctx.advance(900);
  inspect(seeker, empty.id); // still too far
  assert.equal(seeker.frames.at(-1).error, 'room-action');
  seeker.send('pose', {pose: [0,0,1,0]});
  ctx.advance(900);
  inspect(seeker, occupied.id); // facing away
  assert.equal(seeker.frames.at(-1).error, 'room-action');
  seeker.send('pose', {pose: [0,0,1,Math.PI]});
  ctx.advance(900);
  inspect(seeker, empty.id);
  assert.deepEqual(result(seeker), {type: 'event', action: 'seek-inspect', round: 1, found: false});
  assert.equal(result(hider), undefined);
  inspect(seeker, occupied.id); // cooldown
  assert.equal(seeker.frames.at(-1).error, 'room-action');
  ctx.advance(900);
  inspect(seeker, occupied.id);
  assert.deepEqual(result(seeker), {type: 'event', action: 'seek-inspect', round: 1, found: true});
  ctx.tick();
  assert.equal(seeker.snapshot.game.winner, 'monster');
  assert.equal(seeker.snapshot.game.coverMotions[0][0], occupied.id, 'explicit inspection still animates on a winning search');
  assert.equal(hider.snapshot.game.myCover, null);
  assert.equal(seeker.snapshot.players.find(p => p.id === hider.welcome.id).pose, null);
});

test('Seek never exposes an unsearched locker animation to the seeker, even from clear line of sight', () => {
  const locker = {id:'locker:private', entry:[0,1.62,1.3], threshold:[0,1.15,1.6]};
  for (const phase of ['prep','round']) {
    const ctx = arenaContext('seek',{covers:[locker],doors:[]},false);
    const [seeker,hider] = begin(ctx);
    if (phase==='round') ctx.tick(15_050);
    hider.send('cover-enter',{key:locker.id,round:1});
    ctx.tick();
    assert.equal(seeker.snapshot.game.phase,phase);
    assert.equal(hider.snapshot.game.myCover,locker.id);
    assert.equal(hider.snapshot.game.coverMotions[0][0],locker.id);
    assert.equal(seeker.snapshot.game.busyCovers,undefined);
    assert.equal(seeker.snapshot.game.coverMotions,undefined);
    assert.equal(seeker.snapshot.players.find(p=>p.id===hider.welcome.id).pose,null);
  }
});

test('Seek decoy does not send a spatial cue to a seeker on another floor', () => {
  const ctx = arenaContext('seek',undefined,false);
  const [seeker,hider] = begin(ctx,{seekTools:true});
  ctx.tick(15_050);
  const pose = hider.snapshot.players.find(p=>p.id===hider.welcome.id).pose;
  hider.send('pose',{pose:[...pose.slice(0,3),Math.PI]});
  hider.send('seek-decoy',{round:1});
  ctx.tick();
  assert.equal(hider.snapshot.game.seekDecoy,false);
  const room = ctx.hub.rooms.get(seeker.welcome.code);
  room.players.get(seeker.welcome.id).pose = [4,3.6,0,0];
  ctx.tick(3000);
  assert.equal(seeker.frames.some(frame=>frame.action==='seek-decoy'),false);
  // Suppressed playback is consumed, not replayed after returning downstairs.
  room.players.get(seeker.welcome.id).pose = [4,0,0,0];
  ctx.tick(100);
  assert.equal(seeker.frames.some(frame=>frame.action==='seek-decoy'),false);
});

test('Seek tools require matching clients; a legacy reconnect cannot displace an active modern player', () => {
  for (const modernGuest of [false,true]) {
    const ctx = arenaContext('seek',undefined,false);
    const [seeker,hider] = begin(ctx,{seekTools:true},modernGuest ? {seekTools:true} : {});
    ctx.tick(15_050);
    assert.equal(seeker.snapshot.game.seekInspect,modernGuest ? true : undefined);
    assert.equal(hider.snapshot.game.seekDecoy,modernGuest ? true : undefined);
    const legacy = ctx.peer(seeker.welcome.code,hider.welcome.ticket);
    if (modernGuest) {
      assert.equal(legacy.frames[0].error,'room-in-progress');
      assert.equal(hider.socket.readyState,1);
      assert.equal(ctx.peer(seeker.welcome.code,hider.welcome.ticket,{seekTools:true}).welcome.id,hider.welcome.id);
    } else {
      assert.equal(legacy.welcome.id,hider.welcome.id);
      legacy.send('seek-decoy',{round:1});
      assert.equal(legacy.frames.at(-1).error,'room-action');
    }
  }
});

test('expanded Hunt keeps a supporting student connection when an older build tries to return', () => {
  const ctx = arenaContext('hunt',undefined,false);
  const capabilities = {huntTasks:true,huntLid:true,panelRepair:true};
  const [warden,student] = begin(ctx,{},capabilities);
  assert.equal(student.snapshot.game.huntTaskSet,1);
  const oldStudent = ctx.peer(warden.welcome.code,student.welcome.ticket);
  assert.equal(oldStudent.frames[0].error,'room-in-progress');
  assert.equal(student.socket.readyState,1);
  assert.equal(ctx.peer(warden.welcome.code,student.welcome.ticket,capabilities).welcome.id,student.welcome.id);
  assert.equal(ctx.peer(warden.welcome.code,warden.welcome.ticket).welcome.id,warden.welcome.id);
});

test('replacing a live furniture driver releases its old grip without discarding the nearby helper', () => {
  const context = arenaContext('chaos', undefined, false);
  const caps = {grip2:true, commandAcks:true};
  const driver = context.peer(undefined, undefined, caps);
  const helper = context.peer(driver.welcome.code, undefined, caps);
  let seq = 0;
  function item(peer, packet) {
    const request = ++seq;
    peer.send('item', {...packet, round:0, seq:request});
    return peer.frames.findLast(frame => frame.type === 'command-ack' && frame.seq === request)?.accepted;
  }
  context.tick();
  for (const peer of [driver, helper]) peer.send('pose', {pose:peer.snapshot.game.lobbySpawn});
  context.tick();
  const id = 'desk_laminate#replacement';
  const grab = {action:'grab', id, heavy:true, pose:[0,.55,.65,0,0,0,1]};
  assert.equal(item(driver, {...grab, contact:[-.12,.15,0]}), true);
  assert.equal(item(helper, {...grab, contact:[.12,.15,0]}), true);
  context.tick();
  const moved = [.08,.55,.65,0,0,0,1];
  assert.equal(item(driver, {action:'hold', id, pose:moved, heavy:true}), true);
  context.tick();
  const activeItem = () => helper.snapshot.game.items.find(row => row.id === id);
  assert.equal(activeItem().owner, driver.welcome.id);
  assert.equal(activeItem().grips.length, 2);
  const before = activeItem().p.slice();

  // A page reload may reattach the ticket before the first socket's close
  // callback. The fresh client has neither the old held pointer nor the body.
  const refreshed = context.peer(driver.welcome.code, driver.welcome.ticket, caps);
  assert.equal(refreshed.welcome.id, driver.welcome.id);
  context.hub.drop(driver.socket);
  context.tick();
  assert.equal(context.hub.hasClient(refreshed.socket), true, 'late close does not remove the live room slot');
  assert.equal(refreshed.snapshot.owner, refreshed.welcome.id, 'lobby owner is unchanged');
  assert.equal(activeItem().owner, helper.welcome.id, 'physical ownership transfers to the still-held helper grip');
  assert.deepEqual(activeItem().p, before, 'handoff does not discard the accepted transform');
  assert.deepEqual(activeItem().grips.map(row => row.id), [helper.welcome.id]);
  const next = [.14,.55,.65,0,0,0,1];
  assert.equal(item(helper, {action:'hold', id, pose:next, heavy:true}), true);
  context.tick();
  assert.deepEqual(activeItem().p, next.slice(0,3), 'surviving helper can drive a subsequent normal hold step');
});

test('Seek consumes a decoy without publishing sound through a sealed partition', () => {
  const ctx = arenaContext('seek');
  const [seeker, hider] = begin(ctx, {seekTools: true});
  ctx.tick(15_050);
  const pose = hider.snapshot.players.find(p => p.id === hider.welcome.id).pose;
  hider.send('pose', {pose:[...pose.slice(0, 3), Math.PI]});
  hider.send('seek-decoy', {round: 1});
  ctx.tick(3000);
  assert.equal(hider.snapshot.game.seekDecoy, false, 'the toss was accepted and consumed');
  assert.equal(hider.frames.some(frame => frame.action === 'seek-decoy'), false);
  assert.equal(seeker.frames.some(frame => frame.action === 'seek-decoy'), false);
  assert.equal(seeker.snapshot.game.seekDecoys, undefined);
  assert.equal(seeker.snapshot.game.busyCovers, undefined);
});

test('Hunt only shows the Monitor cover motions from a current witnessed entry', () => {
  const covers = [
    {id: 'locker:front', entry: [4, 1.62, 3], threshold: [4, 1.25, 3.6]},
    {id: 'locker:rear', entry: [4, 1.62, -3], threshold: [4, 1.25, -3.6]},
  ];
  const context = arenaContext('hunt', {covers});
  const monitor = context.peer();
  const team = [context.peer(monitor.welcome.code), context.peer(monitor.welcome.code)];
  monitor.send('start');
  for (const player of [monitor, ...team]) player.send('ready', {round: 1});
  context.tick();
  context.tick(20_000);
  assert.equal(monitor.snapshot.game.role, 'monitor');
  assert.equal(monitor.snapshot.game.phase, 'round');
  const room = context.hub.rooms.get(monitor.welcome.code);
  const player = peer => room.players.get(peer.welcome.id);
  const motions = peer => (peer.snapshot.game.coverMotions ?? []).map(([key]) => key);
  player(monitor).pose = [4, 0, 0, Math.PI];
  player(monitor).poseAt = monitor.snapshot.serverTime;
  team.forEach((student, index) => {
    player(student).pose = [4, 0, index ? -3 : 3, 0];
    student.send('cover-enter', {key: covers[index].id, round: 1});
  });
  context.tick();
  assert.deepEqual(motions(monitor), [covers[0].id]);
  assert.equal(monitor.snapshot.game.busyCovers, undefined);
  team.forEach((student, index) => {
    assert.equal(student.snapshot.game.myCover, covers[index].id);
    assert.ok(motions(student).includes(covers[index].id));
    assert.equal(monitor.snapshot.players.find(peer => peer.id === student.welcome.id).pose, null);
  });
  context.tick(1050);
  team[0].send('cover-leave', {key: covers[0].id, round: 1, feet: [4, 0, 2.8]});
  context.tick();
  assert.equal(team[0].snapshot.game.myCover, null);
  assert.ok(motions(team[0]).includes(covers[0].id));
  assert.equal(monitor.snapshot.game.coverMotions, undefined);
  player(monitor).pose = [4, 0, 0, 0];
  player(monitor).poseAt = monitor.snapshot.serverTime;
  player(team[0]).pose = [4, 0, 3, 0];
  team[0].send('cover-enter', {key: covers[0].id, round: 1});
  context.tick();
  assert.equal(team[0].snapshot.game.myCover, covers[0].id);
  assert.ok(motions(team[0]).includes(covers[0].id));
  assert.equal(monitor.snapshot.game.coverMotions, undefined);
});

for (const heavy of [false, true]) {
  test('Hunt entering confirmed cover releases the ' + (heavy ? 'heavy grip' : 'light item') + ' without moving it', () => {
    const cover = {id: 'locker:hunt-item', entry: [4, 1.62, 3], threshold: [4, 1.25, 3.6]};
    const ctx = arenaContext('hunt', {covers: [cover]}, false);
    const [monitor, student] = begin(ctx, {grip2: true});
    ctx.tick(20_000);
    const room = ctx.hub.rooms.get(monitor.welcome.code);
    const peer = room.players.get(student.welcome.id);
    peer.pose = [4, 0, 3, 0];
    const id = heavy ? 'desk_laminate#hunt-fixture' : 'book_fixture';
    const pose = [4, .8, 2.6, 0, 0, 0, 1];
    const findItem = () => monitor.snapshot.game.items.find(item => item.id === id);
    const grab = (key = id) => student.send('item', {
      action: 'grab', id: key, round: 1, pose, heavy, ...(heavy ? {contact: [0, .2, 0]} : {}),
    });
    const itemReset = monitor.snapshot.game.itemReset;
    grab();
    ctx.tick();
    assert.equal(findItem().owner, student.welcome.id);
    if (heavy) assert.equal(findItem().grips[0].id, student.welcome.id);
    const rawItem = room.game.items.get(id);
    student.send('cover-enter', {key: 'locker:missing', round: 1});
    assert.equal(rawItem.owner, student.welcome.id, 'denied entry leaves ownership unchanged');
    ctx.tick(150);
    student.send('cover-enter', {key: cover.id, round: 1});
    assert.equal(rawItem.owner, null, 'release is part of the accepted entry, not deferred until tick');
    assert.equal(rawItem.grips, undefined);
    assert.deepEqual(peer.pose, [4, 0, 3, 0], 'accepted feet do not move into the cabinet');
    ctx.tick();
    assert.equal(student.snapshot.game.myCover, cover.id);
    assert.equal(monitor.snapshot.players.find(player => player.id === student.welcome.id).pose, null);
    assert.equal(findItem().owner, null);
    assert.equal(findItem().state, 'idle');
    assert.deepEqual(findItem().p, pose.slice(0, 3));
    assert.equal(monitor.snapshot.game.itemReset, itemReset);
    student.send('cover-leave', {key: cover.id, feet: [4, 0, 2.8], round: 1});
    ctx.tick();
    assert.equal(student.snapshot.game.myCover, null);
    grab(id + '-next');
    ctx.tick();
    assert.equal(monitor.snapshot.game.items.find(item => item.id === id + '-next')?.owner, student.welcome.id);
  });
}
