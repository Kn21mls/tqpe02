import assert from 'node:assert/strict';
import test from 'node:test';
import {Vector3} from 'three';
import {createArenaRoomRules} from '../room-arena.js';
import {createRoomHub} from '../room-hub.js';
import {compactSnapshots, createSnapshotReader} from '../room-snapshots.js';

const version = '3'.repeat(64);
const locker = {id: 'locker:A', entry: [0,1.62,1.3], threshold: [0,1.15,1.6]};
const desk = {id: 'under:desk', entry: [0,1.62,2.6], threshold: [0,1.15,2.9], prop: 'desk_fixture'};

// In-memory sockets exercise the actual negotiated client format, command
// receipts, filters and room lifecycle. Synthetic geometry only, not a playtest.
function match({count = 2, divider = false, notReady = false, legacyStudent = false, enabled = true} = {}) {
  const nodes = Array.from({length: 12}, (_, i) => ({position: new Vector3(0, 0, i * 1.3)}));
  const arena = {nodes, hunterStart: {position: new Vector3(4,0,0)}, taskNodes: [], contains: () => true};
  function hit(point, direction, range) {
    if (direction.y === -1 && point.y <= range) return {point: new Vector3(point.x, 0, point.z)};
    const wall = (2 - point.x) / direction.x;
    return divider && wall > 0 && wall < range ? {distance: wall} : null;
  }
  let now = 0, code;
  const seek = createArenaRoomRules('seek', arena, hit, {covers:[locker, desk], doors:[]}, {playtestSearch: enabled});
  const hub = createRoomHub({mapVersion:version, modes:{seek}, now: () => now});
  const tick = (ms = 50) => {now += ms; hub.tick();};
  function connect(previous, compatible = true) {
    const frames = [], read = createSnapshotReader();
    const socket = {readyState:1, bufferedAmount:0, send:payload => {
      const frame = JSON.parse(payload);
      frames.push(frame.type === 'snapshot' ? read(frame) : frame);
    }, close() {this.readyState = 3;}};
    const send = data => hub.receive(socket, data);
    send({type:'enter', mode:'seek', version, code, ticket:previous?.ticket, seekTools:true,
      seekSearch:compatible, commandAcks:true, ownerEpoch:true, format:compactSnapshots});
    const hello = frames[0];
    if (previous && !compatible) return hello;
    assert.equal(hello.type, 'welcome');
    code = hello.code;
    return {id:hello.id, ticket:hello.ticket, seq:previous?.seq ?? 0, frames,
      get snapshot() {return frames.findLast(frame => frame.type === 'snapshot');},
      get game() {return this.snapshot.game;},
      get server() {return hub.rooms.get(code).players.get(this.id);},
      sees(peer) {return this.snapshot.players.find(p => p.id === peer.id);},
      command(type, data) {
        send({type, seq:++this.seq, ownerEpoch:this.snapshot.ownerEpoch, round:this.game.round, ...data});
        const ack = frames.at(-1);
        assert.equal(ack.type, 'command-ack');
        return ack.accepted;
      },
      move(pose) {send({type:'pose', pose, body:1});},
      drop() {socket.close(); hub.drop(socket);},
    };
  }
  const peers = Array.from({length:count}, (_, i) => connect(null, !legacyStudent || i === 0));
  const room = hub.rooms.get(code);
  function begin() {
    tick(500);
    assert.equal(peers[0].command('start'), true);
    tick();
    for (const peer of notReady ? peers.slice(0,-1) : peers) assert.equal(peer.command('ready'), true);
    tick(notReady ? room.game.until - now + 1 : 50);
    assert.equal(peers[0].game.phase, 'prep');
    assert.equal(peers[0].game.seekSearch, enabled && !legacyStudent ? true : undefined);
  }
  begin();
  return {peers, room, tick, begin, connect};
}

test('Seek W4: deliberate listening is cancellable, private, slow and can be countered once per round', () => {
  const {peers:[seeker,hider],tick} = match();
  assert.equal(hider.command('cover-enter', {key:locker.id}), true);
  tick();
  assert.equal(seeker.game.busyCovers, undefined);
  assert.equal(seeker.game.coverMotions, undefined);
  assert.equal(seeker.command('seek-listen'), false);
  tick(15000);
  assert.equal(seeker.game.seekListen, true);
  assert.equal(seeker.game.nearby, null);
  assert.equal(hider.command('seek-listen'), false);
  assert.equal(seeker.command('seek-listen'), true);
  assert.equal(seeker.command('seek-listen'), false);
  tick();
  assert.equal(seeker.game.seekCue, 'listening');
  assert.equal(hider.game.seekHold, true);
  assert.equal(hider.command('seek-hold'), true);
  assert.equal(hider.command('seek-hold'), false);
  tick();
  assert.equal(hider.game.seekCue, 'held');
  tick(2250);
  assert.equal(seeker.game.seekCue, 'listening');
  tick(50);
  assert.equal(seeker.game.seekCue, 'quiet');
  assert.equal(seeker.game.seekPulse, undefined);
  assert.equal(seeker.game.seekListen, undefined);
  tick(15600);
  assert.equal(seeker.command('seek-listen'), true);
  tick();
  assert.equal(hider.game.seekHold, undefined);
  assert.equal(hider.game.seekCue, 'warning');
  tick(2350);
  assert.equal(seeker.game.seekCue, 'sound');
  assert.equal(seeker.sees(hider).pose, null);
  assert.equal(hider.game.seekCue, undefined);
  tick(15600);
  assert.equal(seeker.command('seek-listen'), true);
  seeker.move([3,0,0,0]);
  tick();
  assert.equal(seeker.game.seekCue, 'moved');
  assert.equal(seeker.game.seekWait, 5);
  assert.equal(seeker.command('seek-listen'), false);
  tick(4500);
  assert.equal(seeker.game.seekListen, true);
});

test('Seek W4: cover inspection is deliberate; no automatic discovery; a desk and a locker both work', () => {
  const {peers:[seeker,hider],tick} = match();
  assert.equal(hider.command('cover-enter', {key:desk.id}), true);
  tick(300);
  assert.equal(hider.command('cover-leave', {key:desk.id, feet:[0,0,1.6]}), true);
  tick(300);
  assert.equal(hider.command('cover-enter', {key:locker.id}), true);
  tick(300);
  assert.equal(hider.command('cover-leave', {key:locker.id, feet:[0,0,1]}), true);
  tick(300);
  assert.equal(hider.command('cover-enter', {key:locker.id}), true);
  tick(15000);
  for (const x of [3,2,1,0]) {
    tick(300);
    seeker.move([x,0,1,0]);
  }
  tick(1000);
  assert.deepEqual(seeker.game.caught, []);
  assert.equal(seeker.command('seek-inspect', {key:locker.id}), false);
  seeker.move([0,0,1,Math.PI]);
  tick(900);
  assert.equal(seeker.command('seek-inspect', {key:locker.id}), true);
  tick();
  assert.equal(seeker.game.winner, 'monster');
  assert.equal(seeker.game.resultReason, 'all-caught');
  assert.deepEqual(seeker.game.caught, [hider.id]);
  assert.equal(hider.game.myCover, null);
});

test('Seek W4: no catch, listening, body or gear disclosure through a wall or during preparation', () => {
  const {peers:[seeker,hider],tick} = match({divider:true});
  assert.equal(hider.command('item',{action:'grab',id:'bench_fixture',pose:[0,.8,1.3,0,0,0,1]}), true);
  tick();
  assert.deepEqual(seeker.game.items, []);
  assert.equal(seeker.sees(hider).pose, null);
  assert.equal(seeker.game.schoolRevision, -1);
  tick(15000);
  // Place both immediately adjacent to the partition, inside the usual
  // endpoint allowance for long-distance cover visibility.
  seeker.server.pose = [2.04,0,1.3,Math.PI / 2];
  hider.server.pose = [1.96,0,1.3,0];
  hider.server.body = 1;
  assert.equal(hider.command('fall'), true);
  assert.equal(seeker.command('seek-listen'), true);
  tick(2400);
  assert.deepEqual(seeker.game.caught, []);
  assert.equal(seeker.game.seekCue, 'quiet');
  assert.equal(seeker.sees(hider).pose, null);
  assert.equal(seeker.sees(hider).body, undefined);
  assert.equal(seeker.frames.some(f => f.action === 'fall' || f.action === 'item'), false);
});

test('Seek W4: the seeker must face the player; capture retires decoy and grants a seeker-only view', () => {
  const {peers:[seeker,caught,live],tick} = match({count:3});
  tick(15000);
  caught.move([0,0,1.3,Math.PI]);
  assert.equal(caught.command('seek-decoy'), true);
  seeker.server.pose = [0,0,.5,0];
  tick();
  assert.deepEqual(seeker.game.caught, []);
  assert.equal(seeker.sees(caught).pose, null);
  seeker.move([0,0,.5,Math.PI]);
  tick();
  assert.deepEqual(seeker.game.caught, [caught.id]);
  assert.equal(caught.game.seekWatching, true);
  assert.equal(caught.game.seekKnockSeconds, undefined);
  assert.equal(caught.command('seek-listen'), false);
  assert.equal(caught.command('cover-enter',{key:locker.id}), false);
  assert.ok(caught.sees(seeker).pose);
  assert.equal(caught.sees(live).pose, null);
  assert.ok(seeker.sees(live).pose);
  const since = caught.frames.length;
  assert.equal(live.command('item',{action:'grab',id:'bench_fixture',pose:[0,.8,2.6,0,0,0,1]}), true);
  tick();
  assert.deepEqual(caught.game.items, []);
  assert.equal(live.command('cover-enter',{key:desk.id}), true);
  tick();
  assert.equal(caught.game.busyCovers, undefined);
  assert.equal(caught.game.coverMotions, undefined);
  tick(300);
  assert.equal(live.command('cover-leave',{key:desk.id, feet:[0,0,2]}), true);
  assert.equal(live.command('fall'), true);
  tick(3000);
  assert.equal(caught.frames.slice(since).some(f => f.action === 'fall' || f.action === 'item'), false);
  assert.equal(seeker.frames.some(f => f.action === 'seek-decoy'), false);
});

test('Seek W4: active knock misdirects a listener without exposing a hider or rewarding repeat commands', () => {
  const {peers:[seeker,hider],tick} = match();
  tick(15000);
  hider.move([0,0,1.3,Math.PI]);
  assert.equal(hider.command('seek-decoy'), true);
  assert.equal(hider.command('seek-decoy'), false);
  tick(800);
  seeker.server.pose = [0,0,10,Math.PI];
  assert.equal(seeker.command('seek-listen'), true);
  tick(2300);
  assert.equal(hider.game.seekCue, undefined);
  tick(100);
  assert.equal(seeker.game.seekCue, 'sound');
  const events = seeker.frames.filter(f => f.action === 'seek-decoy');
  assert.equal(events.length, 1);
  assert.equal(events[0].from, undefined);
  assert.notDeepEqual(events[0].position, hider.server.pose.slice(0,3));
  assert.equal(seeker.sees(hider).pose, null);
});

test('Seek W4: survival, reconnect and rematch rotate the seeker without replaying the last hint', () => {
  const {peers,begin,tick,connect} = match({count:3});
  const seekers = [];
  for (let i=0; i<3; i++) {
    if (i) begin();
    tick(15000);
    const seeker = peers.find(peer => peer.game.role === 'seeker');
    seekers.push(seeker.id);
    assert.equal(seeker.game.seekListen, true);
    assert.equal(seeker.game.seekCue, undefined);
    assert.equal(seeker.command('seek-listen'), true);
    if (i===0) {
      peers[1].drop();
      peers[1] = connect(peers[1]);
      tick();
      assert.equal(peers[1].game.seekCue, undefined);
    }
    tick(90000);
    assert.equal(seeker.game.winner, 'students');
    assert.equal(seeker.game.resultReason, 'time');
    assert.equal(seeker.sees(peers.find(p => p !== seeker)).pose, null);
  }
  assert.equal(new Set(seekers).size, 3);
});

test('Seek W4: non-roster observer after a load timeout gets no hider stream', () => {
  const {peers:[seeker,hider,observer],tick} = match({count:3,notReady:true});
  assert.equal(observer.game.seekWatching, true);
  assert.equal(observer.sees(hider).pose, null);
  assert.equal(observer.sees(seeker).pose, null);
  tick(15000);
  assert.equal(observer.sees(hider).pose, null);
  assert.ok(observer.sees(seeker).pose);
  assert.equal(observer.command('seek-decoy'), false);
});

test('Seek W4: an inspection scored just before the deadline wins, an expired action does not', () => {
  for (const inTime of [true, false]) {
    const {peers:[seeker,hider],tick} = match();
    assert.equal(hider.command('cover-enter', {key:locker.id}), true);
    tick(15000);
    seeker.server.pose = [0,0,1,Math.PI];
    tick(inTime ? 89999 : 90000);
    assert.equal(seeker.command('seek-inspect', {key:locker.id}), inTime);
    tick();
    assert.equal(seeker.game.winner, inTime ? 'monster' : 'students');
  }
});

test('Seek: mixed peers and disabled hosts retain classic rules; an older rejoin cannot displace a live participant', () => {
  for (const options of [{enabled:false}, {legacyStudent:true}]) {
    const {peers:[seeker, hider], tick} = match(options);
    tick(15000);
    assert.equal(seeker.game.seekListen, undefined);
    assert.equal(seeker.command('seek-listen'), false);
    assert.equal(hider.command('seek-hold'), false);
    assert.equal(hider.game.seekDecoy, true);
  }
  const {peers:[seeker, hider], tick, connect} = match();
  tick(15000);
  assert.equal(connect(hider, false).error, 'room-in-progress');
  assert.equal(hider.server.socket.readyState, 1);
  // The test corridor only extends toward +Z. Aim down it using an accepted pose.
  hider.move([...hider.server.pose.slice(0, 3), Math.PI]);
  tick();
  assert.equal(seeker.command('seek-listen'), true);
  assert.equal(hider.command('seek-decoy'), true);
});
