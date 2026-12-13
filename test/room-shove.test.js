import assert from 'node:assert/strict';
import test from 'node:test';
import {Vector3} from 'three';
import {createRoomHub} from '../room-hub.js';
import {createArenaRoomRules} from '../room-arena.js';
import {carryLocomotion} from '../carry-locomotion.js';
import {poseAirborne, poseDown, poseCarryingPeer, readPoseFlags, createSnapshotWriter, createSnapshotReader} from '../room-snapshots.js';

const version = '3'.repeat(64);
const door = {key: 'hall', center: [2, 1, 0], min: [0, 0, -.02], max: [1, 2, .02],
  matrix: [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 2, 0, 0, 1]};

function roomHarness(mode, obstruction = () => null) {
  const nodes = Array.from({length: 12}, (_, i) => ({position: new Vector3(.9, 0, i * 1.3)}));
  const arena = {nodes, taskNodes: [nodes[1], nodes[4], nodes[7]], hunterStart: nodes[8], contains: () => true};
  function hit(point, direction, range) {
    if (direction.y < -.9 && point.y <= range) return {point: new Vector3(point.x, 0, point.z)};
    const blocked = obstruction(point, direction, range);
    if (blocked) return blocked;
    const wall = (2 - point.x) / direction.x;
    return wall > 0 && wall < range ? {distance: wall} : null;
  }
  let now = 1000;
  const rooms = createRoomHub({mapVersion: version, modes: {[mode]: createArenaRoomRules(mode, arena, hit, {doors: [door]})},
    now: () => now});
  function join(code, ticket, supportsShove = true, supportsCarry = true) {
    const frames = [];
    let seq = ticket ? 100 : 0;
    const socket = {readyState: 1, bufferedAmount: 0, send: raw => frames.push(JSON.parse(raw)), close() { this.readyState = 3; }};
    rooms.receive(socket, {type: 'enter', version, mode, code, ticket, shove: supportsShove, bodyCarry: supportsCarry, commandAcks: true});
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

test('standing after a shove requires shoulder clearance as well as a clear centre', () => {
  const {actor, target, tick, begin} = roomHarness('chaos', (point, direction, range) => {
    if (Math.abs(direction.y) < .99 || point.x < 1.10 || point.x > 1.17 || Math.abs(point.z + 1) > .12) return null;
    const distance = (1.43 - point.y) / direction.y;
    return distance > 0 && distance < range ? {distance} : null;
  });
  begin();
  tick(3050); tick(4010);
  aim(actor, .9, 0);
  aim(target, .9, -1);
  assert.equal(request(actor, target), true);
  tick(1200);
  assert.equal(target.send('stand', {pose: [.9, 0, -1, 0]}), false, 'an adjacent shelf catches the shoulder');
  assert.equal(target.send('stand', {pose: [.5, 0, -1, 0]}), true, 'a nearby position with a clear footprint works');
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

function carrySetup(wall = false, wallStart = 1.9) {
  const result = roomHarness('chaos');
  const {actor: victim, target: foe, ally: carrier, tick, begin} = result;
  begin();
  tick(3050); tick(4010);
  if (wall) {
    aim(victim, wallStart, 0);
    aim(foe, 1.2, 0, -Math.PI / 2);
    aim(carrier, 1.1, -.15);
  } else {
    aim(victim, .9, -1);
    aim(foe, .9, 0);
    aim(carrier, .9, -.2);
  }
  assert.equal(request(foe, victim), true);
  tick();
  return {...result, victim, foe, carrier};
}
function offer(carrier, victim, tick) {
  assert.equal(carrier.send('carry', {action:'offer',target:victim.welcome.id}), true);
  tick();
  return victim.snapshot.game.carryOffers[0].id;
}
const feet = victim => victim.snapshot.game.myShove?.feet;

test('ally carry requires explicit consent, moves real authority poses and allows unilateral drop', () => {
  for (const cancelBy of ['carrier','victim']) {
    const {victim, foe, carrier, rooms, tick} = carrySetup();
    assert.deepEqual(carrier.snapshot.game.carryTargets, [victim.welcome.id]);
    assert.equal(foe.send('carry', {action:'offer',target:victim.welcome.id}), false, 'opponents cannot offer');
    const id=offer(carrier,victim,tick);
    assert.equal(foe.snapshot.game.carryOffers, undefined);
    assert.equal(carrier.send('carry',{action:'accept',offerId:id}),false,'carrier cannot consent for victim');
    assert.equal(victim.send('carry',{action:'accept',offerId:id+1}),false,'a stale offer cannot authorize motion');
    rooms.receive(carrier.socket,{type:'pose',pose:[.9,0,-.35,0]});
    tick(100);
    assert.deepEqual(feet(victim),[.9,0,-1], 'an offer cannot move its target');
    const observedCarrier = () => foe.snapshot.players.find(p => p.id === carrier.welcome.id);
    assert.equal(Boolean(observedCarrier().body & poseCarryingPeer), false, 'an offer has no carrier posture');
    assert.equal(victim.send('carry',{action:'accept',offerId:id}),true);
    tick(1_300);
    assert.equal(victim.snapshot.game.carriedBy,carrier.welcome.id);
    assert.equal(carrier.snapshot.game.carryPartner,victim.welcome.id);
    assert.equal(Boolean(observedCarrier().body & poseCarryingPeer), true);
    assert.equal(foe.snapshot.game.carryPartner, undefined, 'observers only see posture, not private consent state');
    assert.equal(victim.send('stand',{pose:[.9,0,-1,0]}),false,'stand is blocked until either participant drops');
    rooms.receive(carrier.socket,{type:'pose',pose:[.9,0,-.55,0]});
    tick();
    const z = feet(victim)[2];
    assert.ok(z < -1.19 && z > -1.21);
    const observed = foe.snapshot.players.find(p=>p.id===victim.welcome.id);
    assert.equal(observed.body,poseDown);
    assert.deepEqual(observed.pose.slice(0,3),feet(victim));
    assert.equal(({carrier,victim})[cancelBy].send('carry',{action:'cancel'}),true);
    tick();
    assert.equal(victim.snapshot.game.carriedBy,undefined);
    assert.equal(carrier.snapshot.game.carryPartner,undefined);
    assert.equal(Boolean(observedCarrier().body & poseCarryingPeer), false, 'drop clears the replicated posture');
    assert.deepEqual(feet(victim),observed.pose.slice(0,3),'drop keeps last valid anchor');
    assert.equal(victim.send('stand',{pose:observed.pose}),true);
  }
});

test('carry cancels safely at obstructions and on carrier disconnect; declined or expired offers do not move anyone', () => {
  const wall = carrySetup(true);
  const id = offer(wall.carrier,wall.victim,wall.tick);
  assert.equal(wall.victim.send('carry',{action:'accept',offerId:id}),true);
  wall.tick(150);
  wall.rooms.receive(wall.carrier.socket,{type:'pose',pose:[1.45,0,-.15,0]});
  wall.tick();
  assert.equal(wall.carrier.peer.pose[0],1.45,'the carrier can move when only the carried capsule is blocked');
  assert.deepEqual(feet(wall.victim),[1.9,0,0]);
  assert.equal(wall.victim.snapshot.game.carriedBy,undefined);

  const {victim,carrier,join,rooms,tick} = carrySetup();
  const expired=offer(carrier,victim,tick);
  tick(5_100);
  assert.equal(victim.send('carry',{action:'accept',offerId:expired}),false);
  assert.deepEqual(feet(victim),[.9,0,-1]);
  const decline=offer(carrier,victim,tick);
  assert.equal(victim.send('carry',{action:'decline',offerId:decline}),true);
  assert.equal(victim.send('carry',{action:'accept',offerId:decline}),false);
  tick(2_100);
  const approved=offer(carrier,victim,tick);
  assert.equal(victim.send('carry',{action:'accept',offerId:approved}),true);
  tick();
  assert.equal(victim.snapshot.game.carriedBy,carrier.welcome.id);
  carrier.socket.close();
  rooms.drop(carrier.socket);
  tick();
  assert.equal(victim.snapshot.game.carriedBy,undefined);
  assert.deepEqual(feet(victim),[.9,0,-1]);
  const replacement=join(carrier.welcome.code,carrier.welcome.ticket,true,false);
  tick();
  assert.equal(replacement.snapshot.game.carryTargets,undefined);
  assert.equal(replacement.send('carry',{action:'offer',target:victim.welcome.id}),false);
});


test('short real-rate carry steps check the passenger flank without blocking the carrier', () => {
  const {victim, carrier, rooms, tick} = carrySetup(true, 1.70);
  const id = offer(carrier, victim, tick);
  assert.equal(victim.send('carry', {action: 'accept', offerId: id}), true);
  tick(50);

  // Adjacent to the wall but parallel to it, carrying remains possible.
  rooms.receive(carrier.socket, {type: 'pose', pose: [1.1, 0, -.22, 0]});
  tick(50);
  assert.equal(victim.snapshot.game.carriedBy, carrier.welcome.id);
  assert.ok(Math.abs(feet(victim)[2] + .07) < 1e-6);
  const safe = feet(victim).slice();

  // An 8 cm step is ordinary at this snapshot interval. The carrier is
  // still clear, but the passenger's outer body sample crosses the wall.
  rooms.receive(carrier.socket, {type: 'pose', pose: [1.18, 0, -.22, 0]});
  tick(50);
  assert.equal(carrier.peer.pose[0], 1.18);
  assert.equal(victim.snapshot.game.carriedBy, undefined);
  assert.deepEqual(feet(victim), safe);
});


test('compact snapshots preserve authority-only carrier posture on visible avatars', () => {
  const write = createSnapshotWriter(), read = createSnapshotReader();
  const payload = read(JSON.parse(write({players:[
    {id:'a', name:'carrier', pose:[0,0,0,0], body:poseCarryingPeer | poseAirborne},
    {id:'b', name:'hidden', pose:null, body:poseCarryingPeer},
    {id:'c', name:'fallen', pose:[1,0,1,0], body:poseDown},
  ]})));
  assert.equal(payload.players[0].body, poseCarryingPeer | poseAirborne);
  assert.equal(payload.players[1].body, undefined);
  assert.equal(payload.players[2].body, poseDown);
  assert.equal(readPoseFlags(poseCarryingPeer), undefined, 'clients cannot author carrier pose');
  assert.equal(readPoseFlags(poseCarryingPeer | poseAirborne), undefined);
});

test('consent cannot start player carry while the intended carrier is a co-op furniture helper', () => {
  const {victim, foe, carrier, tick} = carrySetup();
  const id = offer(carrier, victim, tick);
  foe.peer.grip2 = carrier.peer.grip2 = true;
  const prop = {round:1,id:'desk_laminate#carry-helper',heavy:true,pose:[.9,1,-.5,0,0,0,1],contact:[0,.1,.05]};
  assert.equal(foe.send('item',{...prop,action:'grab'}), true);
  assert.equal(carrier.send('item',{...prop,action:'grab'}), true);
  tick();
  assert.equal(carrier.snapshot.game.items[0].grips.length, 2);
  assert.equal(carrier.snapshot.game.items[0].owner, foe.welcome.id, 'carrier is a helper, not item owner');
  assert.equal(victim.send('carry',{action:'accept',offerId:id}), false);
  tick();
  assert.equal(victim.snapshot.game.carriedBy, undefined);
});

test('holding movement controls during an accepted carry survives a 150 ms position update', () => {
  const {victim, carrier, rooms, tick} = carrySetup();
  const offerId = offer(carrier, victim, tick);
  assert.equal(carryLocomotion(carrier.snapshot.game), null, 'offer alone cannot change controls');
  assert.equal(victim.send('carry', {action:'accept', offerId}), true);
  tick(50);
  assert.equal(victim.snapshot.game.carriedBy, carrier.welcome.id);
  const pace = carryLocomotion(carrier.snapshot.game);
  assert.ok(pace > 2 && pace < 2.8, 'accepted carrier uses walking pace, not desktop/touch sprint');
  assert.equal(carryLocomotion(victim.snapshot.game), null, 'the passenger uses the existing recovery rules');
  const position = carrier.peer.pose.slice();
  const before = feet(victim).slice();
  rooms.receive(carrier.socket, {type:'pose', pose:position});
  tick(150);
  position[2] -= .150 * pace;
  rooms.receive(carrier.socket, {type:'pose', pose:position});
  tick(50);

  assert.ok(carrier.peer.pose.every((value, i) => Math.abs(value - position[i]) < .001), 'normal movement is accepted by the room pose envelope');
  assert.equal(victim.snapshot.game.carriedBy, carrier.welcome.id, 'consented carry must survive ordinary held movement controls');
  assert.ok(feet(victim)[2] < before[2] - .3, 'passenger follows the accepted step');

  assert.equal(carrier.send('carry', {action:'cancel'}), true);
  tick(50);
  assert.equal(carryLocomotion(carrier.snapshot.game), null, 'ordinary controls resume after drop');
  const dropped = feet(victim).slice();
  position[2] -= .15 * 4.3;
  tick(100);
  rooms.receive(carrier.socket, {type:'pose', pose:position});
  tick(50);
  assert.ok(carrier.peer.pose.every((value, i) => Math.abs(value - position[i]) < .001), 'uncarrying player retains ordinary sprint allowance');
  assert.deepEqual(feet(victim), dropped, 'passenger stays at the accepted drop');
});
