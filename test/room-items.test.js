import assert from 'node:assert/strict';
import test from 'node:test';
import {Vector3} from 'three';
import {createRoomHub} from '../room-hub.js';
import {createArenaRoomRules} from '../room-arena.js';
import {createRoomItems} from '../room-items.js';

const version = '5'.repeat(64);

function setup(mode = 'chaos') {
  let clock = 1000;
  const nodes = Array.from({length: 12}, (_, i) => ({position: new Vector3(0, 0, i * 1.3)}));
  const arena = {
    nodes, hunterStart: {position: new Vector3(4, 0, 0)}, taskNodes: [nodes[1], nodes[4], nodes[7]],
    contains: (x, z) => Math.abs(x) < 20 && Math.abs(z) < 20,
  };
  function hit(point, direction, range) {
    if (direction.y < -.99) return point.y <= range ? {point: new Vector3(point.x, 0, point.z)} : null;
    return null;
  }
  const hub = createRoomHub({mapVersion: version, modes: {[mode]: createArenaRoomRules(mode, arena, hit)}, now: () => clock});
  const peers = [];
  function peer(code, ticket) {
    const frames = [];
    const socket = {
      readyState: 1, bufferedAmount: 0,
      send: payload => frames.push(JSON.parse(payload)),
      close() { this.readyState = 3; },
    };
    hub.receive(socket, {type: 'enter', mode, version, code, ticket, name: 'Игрок'});
    const entry = {
      socket, frames, welcome: frames[0],
      send: (type, data) => hub.receive(socket, {type, ...data}),
      get snapshot() { return frames.findLast(frame => frame.type === 'snapshot'); },
      get event() { return frames.findLast(frame => frame.type === 'event'); },
      lose() { socket.close(); hub.drop(socket); },
    };
    peers.push(entry);
    return entry;
  }
  return {
    peer, hub,
    advance(ms) { clock += ms; },
    tick(ms = 50) { clock += ms; hub.tick(); },
    room: () => [...hub.rooms.values()][0],
  };
}

function stand(context, peer, pose = [0, 0, 0, 0]) {
  const room = context.room();
  const player = room.players.get(peer.welcome.id);
  player.pose = pose;
  player.poseAt = 1000;
  return player;
}

function prop() {
  return [0, 1, .8, 0, 0, 0, 1];
}

test('only one player can own a prop at a time', () => {
  const context = setup();
  const host = context.peer();
  const guest = context.peer(host.welcome.code);
  stand(context, host);
  stand(context, guest);
  const id = 'chair_beech@0,0:1';
  host.send('item', {round: 0, action: 'grab', id, pose: prop()});
  context.tick();
  assert.equal(host.event.action, 'item');
  assert.equal(host.event.owner, host.welcome.id);
  assert.equal(host.snapshot.game.items[0].owner, host.welcome.id);

  host.send('item', {round: 0, action: 'grab', id: 'chair_beech@0,0:9', pose: prop()});
  context.tick();
  assert.equal(host.event.reason, 'owner');
  assert.equal(host.snapshot.game.items.length, 1);

  guest.send('item', {round: 0, action: 'grab', id, pose: prop()});
  context.tick();
  assert.equal(guest.event.action, 'item-reject');
  assert.equal(guest.event.reason, 'busy');
  assert.equal(guest.snapshot.game.items[0].owner, host.welcome.id);

  const carried = [.55, 1.15, .8, 0, Math.SQRT1_2, 0, Math.SQRT1_2];
  host.send('item', {round: 0, action: 'hold', id, pose: carried});
  context.tick();
  assert.deepEqual(guest.snapshot.game.items[0].p, carried.slice(0, 3));
  assert.ok(Math.abs(guest.snapshot.game.items[0].q[1] - Math.SQRT1_2) < 1e-9);
  guest.send('item', {round: 0, action: 'throw', id, pose: carried, velocity: [2, 1, 0]});
  context.tick();
  assert.equal(guest.event.reason, 'owner');
  assert.equal(guest.snapshot.game.items[0].owner, host.welcome.id);

  host.send('item', {round: 0, action: 'drop', id, pose: prop()});
  context.tick();
  assert.equal(host.snapshot.game.items[0].state, 'idle');
  guest.send('item', {round: 0, action: 'grab', id, pose: prop()});
  context.tick();
  assert.equal(guest.event.action, 'item');
  assert.equal(guest.snapshot.game.items[0].owner, guest.welcome.id);
});

test('a grab outside reach and a throw faster than the cap are refused', () => {
  const context = setup();
  const host = context.peer();
  stand(context, host);
  const id = 'chair_beech@0,0:2';
  host.send('item', {round: 0, action: 'grab', id, pose: [20, 1, 0, 0, 0, 0, 1]});
  context.tick();
  assert.equal(host.event.action, 'item-reject');
  assert.equal(host.event.reason, 'reach');

  host.send('item', {round: 0, action: 'grab', id, pose: prop()});
  context.tick();
  host.send('item', {round: 0, action: 'throw', id, pose: prop(), velocity: [20, 0, 0]});
  context.tick();
  assert.equal(host.event.action, 'item-reject');
  assert.equal(host.event.reason, 'throw');
  assert.equal(host.snapshot.game.items[0].owner, host.welcome.id);
});

test('dropping the owner releases the prop, and reconnect can take it back', () => {
  const context = setup();
  const host = context.peer();
  const guest = context.peer(host.welcome.code);
  stand(context, host);
  stand(context, guest);
  const id = 'table_white@0,0:3';
  host.send('item', {round: 0, action: 'grab', id, pose: prop()});
  context.tick();
  const checkpoint = context.hub.checkpoint(host.welcome.code);
  host.lose();
  context.tick();
  assert.equal(guest.snapshot.game.items[0].state, 'idle');
  assert.equal(guest.snapshot.game.items[0].owner, null);
  guest.send('item', {round: 0, action: 'grab', id, pose: prop()});
  context.tick();
  assert.equal(guest.snapshot.game.items[0].owner, guest.welcome.id);

  const saved = [...checkpoint.game.items.values()].find(item => item.id === id);
  assert.equal(saved.state, 'held');
  assert.equal(saved.owner, host.welcome.id);
});

test('the authority lands a thrown prop on the floor', () => {
  const context = setup();
  const host = context.peer();
  stand(context, host);
  const id = 'chair_beech@0,0:4';
  host.send('item', {round: 0, action: 'grab', id, pose: prop()});
  context.tick();
  host.send('item', {round: 0, action: 'throw', id, pose: prop(), velocity: [2, 1, 0]});
  context.tick();
  assert.equal(host.snapshot.game.items[0].state, 'flying');
  for (let step = 0; step < 40; step++) {
    context.tick(100);
    if (host.snapshot.game.items[0].state === 'idle') break;
  }
  const landed = host.snapshot.game.items[0];
  assert.equal(landed.state, 'idle');
  assert.ok(Math.abs(landed.p[1] - .06) < .2, 'height ' + landed.p[1]);
  assert.ok(landed.p[0] > .9, 'moved forward ' + landed.p[0]);
});

test('a new round clears moved props and bumps the reset counter', () => {
  const context = setup();
  const host = context.peer();
  const guest = context.peer(host.welcome.code);
  stand(context, host);
  stand(context, guest);
  const id = 'chair_beech@0,0:5';
  host.send('item', {round: 0, action: 'grab', id, pose: prop()});
  context.tick();
  assert.equal(host.snapshot.game.itemReset, 0);
  assert.equal(host.snapshot.game.items.length, 1);
  host.send('start');
  context.tick();
  assert.equal(host.snapshot.game.phase, 'loading');
  assert.equal(host.snapshot.game.itemReset, 1);
  assert.equal(host.snapshot.game.items, undefined);

  // A restored authority keeps the idle props and the reset marker.
  const room = context.room();
  const checkpoint = context.hub.checkpoint(room.code);
  assert.equal(checkpoint.game.itemReset, 1);
});

test('heavy ownership follows the accepted centre, rejects wall crossing on hold and drop, and cannot be reclassified or thrown', () => {
  const actor = {id: 'a', pose: [0, 0, 0, 0]}, observer = {id: 'b', pose: [0, 0, 0, 0]};
  const state = {game: {}}, sent = {a: [], b: []};
  state.broadcast = (event, accepts) => {
    for (const peer of [actor, observer]) if (!accepts || accepts(peer)) sent[peer.id].push(event);
  };
  const hit = (from, direction, length) => {
    const distance = (.75 - from.x) / direction.x;
    return distance > 0 && distance < length ? {distance} : null;
  };
  const items = createRoomItems(hit);
  const id = 'desk_laminate#heavy';
  const pose = (x, y = .45) => [x, y, -.8, 0, 0, 0, 1];
  let stamp = 1000;
  const send = (action, x, data = {}) => items.command(state, actor, {type:'item',action,id,pose:pose(x),...data}, stamp += 100, true);
  assert.equal(send('grab', 0, {heavy:true}), true);
  assert.equal(send('hold', .3, {heavy:false}), true);
  assert.equal(items.snapshot(state.game).items[0].state, 'push', 'pose packets cannot switch grip class');
  assert.equal(send('throw', .3, {velocity:[2,1,0]}), false, 'grounded heavy item is not a throwable');
  assert.equal(send('hold', 1.15), false);
  assert.deepEqual(items.snapshot(state.game).items[0], {id, p:[.3,.45,-.8],q:[0,0,0,1],owner:null,state:'idle'});
  assert.equal(sent.a.at(-1).reason, 'blocked');
  assert.ok(!sent.b.some(frame => frame.action === 'item-reject'), 'blocked feedback is private');

  assert.equal(send('grab', .3, {heavy:false}), true);
  assert.equal(items.snapshot(state.game).items[0].state,'push', 'ownership handoff keeps known heavy class');
  assert.equal(send('hold', .4, {pose:pose(.4,1.1)}), false, 'reject a large lift between pose samples');
  assert.equal(send('grab', .3, {heavy:true}), true);
  assert.equal(send('drop', 1.15), false, 'release cannot bypass accepted path');
  assert.deepEqual(items.snapshot(state.game).items[0].p,[.3,.45,-.8]);
  assert.equal(items.snapshot(state.game).items[0].owner,null);
});

test('heavy centre sweep checks an accepted remote player on this floor but lets an existing overlap escape', () => {
  const actor = {id:'a',socket:{},pose:[0,0,0,0]};
  const peer = {id:'b',socket:{},pose:[.8,0,-.8,0]};
  const room = {game:{},players:new Map([[actor.id,actor],[peer.id,peer]])};
  const items = createRoomItems(()=>null);
  const id='desk_laminate#heavy-peer';
  const send=(action,x)=>items.command(room,actor,{type:'item',action,id,heavy:true,pose:[x,.45,-.8,0,0,0,1]},1000,true);
  assert.equal(send('grab',0),true);
  assert.equal(send('hold',1.6),false,'the end point can be clear but its swept segment crosses a peer');
  assert.equal(items.snapshot(room.game).items[0].p[0],0);
  assert.equal(send('grab',0),true);
  peer.pose[1]=3.6;
  assert.equal(send('hold',.5),true,'the same xz on another floor is clear');
  peer.pose[1]=0;
  assert.equal(send('hold',.35),true,'allow existing overlap to move away monotonically');
  assert.equal(send('drop',.40),false,'even a small movement deeper into an overlap is rejected');
  assert.equal(items.snapshot(room.game).items[0].p[0],.35);
});
