import assert from 'node:assert/strict';
import test from 'node:test';
import {Vector3} from 'three';
import {createRoomHub} from '../room-hub.js';
import {createArenaRoomRules} from '../room-arena.js';
import {createRoomItems} from '../room-items.js';

const version = '5'.repeat(64);

function setup(mode = 'chaos', obstacle = () => null) {
  let clock = 1000;
  const nodes = Array.from({length: 12}, (_, i) => ({position: new Vector3(0, 0, i * 1.3)}));
  const arena = {
    nodes, hunterStart: {position: new Vector3(4, 0, 0)}, taskNodes: [nodes[1], nodes[4], nodes[7]],
    contains: (x, z) => Math.abs(x) < 20 && Math.abs(z) < 20,
  };
  function hit(point, direction, range, ignorePropId) {
    if (direction.y < -.99) return point.y <= range ? {point: new Vector3(point.x, 0, point.z)} : null;
    return obstacle(point, direction, range, ignorePropId);
  }
  const hub = createRoomHub({mapVersion: version, modes: {[mode]: createArenaRoomRules(mode, arena, hit)}, now: () => clock});
  const peers = [];
  function peer(code, ticket, grip2) {
    const frames = [];
    const socket = {
      readyState: 1, bufferedAmount: 0,
      send: payload => frames.push(JSON.parse(payload)),
      close() { this.readyState = 3; },
    };
    hub.receive(socket, {type: 'enter', mode, version, code, ticket, grip2, name: 'Игрок'});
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


test('2.0 negotiates a single driver, bounds helper motion, preserves pose on handoff and accepts legacy peers', () => {
  const c = setup(), a = c.peer(null, null, true), b = c.peer(a.welcome.code, null, true);
  const legacy = c.peer(a.welcome.code);
  stand(c,a,[0,0,0,0]); stand(c,b,[0,0,1.7,0]); stand(c,legacy,[-2.3,0,0,0]);
  const id = 'desk_laminate#cooperative', pose = prop();
  const send = (p, action, fields = {}) => p.send('item',{id,action,round:0,pose,heavy:true,...fields});
  send(a,'grab',{contact:[0,0,-.32]});
  send(b,'grab',{contact:[0,0,.40]});
  c.tick();
  let item = a.snapshot.game.items[0];
  assert.equal(a.snapshot.game.grip2,true);
  assert.equal(legacy.snapshot.game.grip2,undefined);
  assert.equal(legacy.snapshot.game.items[0].grips,undefined);
  assert.deepEqual(item.grips.map(g => g.id),[a.welcome.id,b.welcome.id]);
  assert.equal(item.owner,a.welcome.id);
  assert.deepEqual(item.grips[1].local,[0,0,.40]);
  send(b,'hold',{pose:[.40,1,.8,0,0,0,1]});
  send(legacy,'grab',{contact:[0,0,.4]});
  assert.equal(b.event.reason,'owner');
  assert.equal(legacy.event.reason,'busy');
  c.advance(60);
  b.send('pose',{pose:[.24,0,1.7,0]});
  c.tick();
  item=a.snapshot.game.items[0];
  assert.ok(item.grips[1].step[0] > 0 && item.grips[1].step[0] < .20);
  assert.equal(item.grips[1].step[1],0);
  assert.equal(b.snapshot.game.items[0].grips.some(g => g.step),false,'only driver receives intent');
  c.tick(500);
  assert.equal(a.snapshot.game.items[0].grips[1].step,undefined);
  send(a,'hold',{pose:[.16,1,.8,0,0,0,1]});
  send(a,'drop',{pose:[14,1,14,0,0,0,1]});
  c.tick();
  assert.deepEqual(b.snapshot.game.items[0].p,[.16,1,.8]);
  assert.equal(b.snapshot.game.items[0].owner,b.welcome.id);
  assert.deepEqual(b.snapshot.game.items[0].grips.map(g => g.id),[b.welcome.id]);
  b.send('fall',{round:0});
  c.tick();
  assert.equal(a.snapshot.game.items[0].state,'idle');
  assert.deepEqual(a.snapshot.game.items[0].p,[.16,1,.8]);
});

test('2.0 checks a fixed local contact, prevents impossible grabs, overlong driver steps and cleans disconnects', () => {
  const c = setup('chaos',(point,dir,range) => {
    if (!dir.z) return null;
    const distance = (1.15-point.z)/dir.z;
    return distance > 0 && distance < range ? {distance,point:point.clone().addScaledVector(dir,distance)} : null;
  });
  const a=c.peer(null,null,true), b=c.peer(a.welcome.code,null,true);
  stand(c,a,[0,0,0,0]); const peer=stand(c,b,[0,0,1.65,0]);
  const id='desk_laminate#contact';
  const send = (p,action,fields={}) => p.send('item',{id,action,round:0,heavy:true,pose:prop(),...fields});
  send(a,'grab',{contact:[100,0,0]});
  assert.equal(a.event.reason,'reach');
  send(a,'grab',{contact:[0,0,-.3]});
  send(b,'grab',{contact:[0,0,.27]});
  assert.equal(b.event.reason,'busy','wall between accepted body and contact');
  peer.pose=[.9,0,.8,0];
  send(b,'grab',{contact:[.35,0,0]});
  c.tick();
  assert.equal(a.snapshot.game.items[0].grips.length,2);
  // A helper's invalid transform is not used to leave its own grip.
  send(b,'drop',{pose:null});
  c.tick();
  assert.equal(a.snapshot.game.items[0].owner,a.welcome.id);
  assert.equal(a.snapshot.game.items[0].grips.length,1);
  send(b,'grab',{contact:[.35,0,0]});
  a.lose();
  c.tick();
  assert.equal(b.snapshot.game.items[0].owner,b.welcome.id);
  send(b,'hold',{pose:[1.6,1,.8,0,0,0,1]});
  c.tick();
  assert.equal(b.event.reason,'blocked');
  assert.equal(b.snapshot.game.items[0].state,'idle');
  assert.deepEqual(b.snapshot.game.items[0].p,prop().slice(0,3));
});

test('only the last orderly 2.0 driver can coast, bounded by total travel, floor height, time and new grabs', () => {
  const c=setup(), a=c.peer(null,null,true), b=c.peer(a.welcome.code,null,true);
  stand(c,a,[0,0,0,0]); stand(c,b,[0,0,1.7,0]);
  const id='desk_laminate#coast';
  const send=(p, action, x=0, extra={})=>p.send('item',{id,action,round:0,heavy:true,pose:[x,1,.8,0,0,0,1],...extra});
  const state=p=>p.snapshot.game.items[0];
  send(a,'grab',0,{contact:[0,0,-.3]});
  send(b,'grab',0,{contact:[0,0,.3]});
  send(a,'drop',0,{coast:true});
  send(a,'settle',.1);
  c.tick();
  assert.equal(state(b).owner,b.welcome.id,'handoff does not open a coast lease');
  assert.equal(state(b).p[0],0);
  send(b,'drop',0,{coast:true});
  send(a,'settle',.08);
  send(b,'settle',.15);
  c.tick();
  assert.equal(state(a).owner,null);
  assert.equal(state(a).state,'idle');
  assert.equal(state(a).p[0],.15);
  assert.equal(state(a).coast,undefined,'lease is never in public snapshots');
  send(b,'settle',0); // 0.15 m out and another 0.15 m back; net zero is not free
  send(b,'settle',.17);
  c.tick();
  assert.equal(state(a).p[0],.15,'overtravel revokes the tail');
  send(b,'grab',.15,{contact:[0,0,.3]});
  send(b,'drop',0,{coast:true});
  send(b,'settle',.16,{pose:[.16,1.081,.8,0,0,0,1]});
  c.tick();
  assert.equal(state(a).p[0],.15,'vertical cap');
  send(b,'grab',.15,{contact:[0,0,.3]});
  send(b,'drop',0,{coast:true});
  c.tick(550);
  send(b,'settle',.16);
  c.tick();
  assert.equal(state(a).p[0],.15,'time cap');
  send(b,'grab',.15,{contact:[0,0,.3]});
  send(b,'drop',0,{coast:true});
  send(a,'grab',.15,{contact:[0,0,-.3]});
  send(b,'settle',.18);
  c.tick();
  assert.equal(state(a).owner,a.welcome.id);
  assert.equal(state(a).p[0],.15,'fresh grab revokes previous tail');
});

test('2.0 coast cannot cross wall or survive blocked sweep, disconnect, fall or reconnect', () => {
  const c=setup('chaos',(point,dir,reach)=>{
    if (!dir.x) return null;
    const distance=(.1-point.x)/dir.x;
    return distance>0&&distance<reach ? {distance,point:point.clone().addScaledVector(dir,distance)} : null;
  });
  const a=c.peer(null,null,true), observer=c.peer(a.welcome.code);
  stand(c,a,[0,0,0,0]); stand(c,observer,[0,0,3,0]);
  const id='desk_laminate#coast-wall';
  const send=(p, action, x=0, coast=true)=>p.send('item',{id,action,round:0,heavy:true,coast,contact:[0,0,-.3],pose:[x,1,.8,0,0,0,1]});
  send(a,'grab'); send(a,'drop',0,false); send(a,'settle',.03); c.tick();
  assert.equal(observer.snapshot.game.items[0].p[0],0,'forced drop does not grant a tail');
  send(a,'grab'); send(a,'drop'); send(a,'settle',.15); send(a,'settle',.02); c.tick();
  assert.equal(observer.snapshot.game.items[0].p[0],0,'wall crossing revokes lease');
  send(a,'grab'); send(a,'drop'); a.lose();
  const back=c.peer(a.welcome.code,a.welcome.ticket,true);
  send(back,'settle',.02); c.tick();
  assert.equal(observer.snapshot.game.items[0].p[0],0,'disconnect and reconnect do not restore a coast lease');
  send(back,'grab'); send(back,'drop');
  back.send('fall',{round:0});
  send(back,'settle',.02); c.tick();
  assert.equal(observer.snapshot.game.items[0].p[0],0,'fall revokes lease');
});

test('a 2.0 driver losing contact cannot move or drop its remaining crew before tick', () => {
  const c = setup(), a = c.peer(null, null, true), b = c.peer(a.welcome.code, null, true);
  const driver = stand(c, a, [0, 0, 0, 0]);
  stand(c, b, [0, 0, 1.7, 0]);
  const id = 'desk_laminate#reach-handoff';
  const send = (p, action, fields = {}) => p.send('item',
    {id, action, round: 0, pose: prop(), heavy: true, ...fields});
  send(a, 'grab', {contact: [0, 0, -.32]});
  send(b, 'grab', {contact: [0, 0, .40]});
  c.advance(100);
  // The current accepted avatar position is less than 5 m from the desk,
  // but can no longer physically reach its own grasp point.
  driver.pose = [0, 0, -2.1, 0];
  send(a, 'hold', {pose: [.16, 1, .8, 0, 0, 0, 1]});
  assert.equal(a.event.reason, 'reach');
  assert.equal(b.event.owner, b.welcome.id, 'handoff is announced at once');
  c.tick();
  const item = b.snapshot.game.items[0];
  assert.deepEqual(item.p, prop().slice(0, 3), 'do not commit the rejected pose');
  assert.equal(item.owner, b.welcome.id);
  assert.deepEqual(item.grips.map(({id}) => id), [b.welcome.id]);
  send(b, 'hold', {pose: [.16, 1, .8, 0, 0, 0, 1]});
  c.tick();
  assert.equal(a.snapshot.game.items[0].p[0], .16);
});


test('a 2.0 grip and hold see through only the held prop’s own authored collision faces', () => {
  const id = 'leather_red#exact-contact';
  let foreignObstacle = false, sawExact = 0;
  const c = setup('chaos', (point, dir, range, ignorePropId) => {
    if (!dir.z) return null;
    if (ignorePropId === id) sawExact++;
    const own = ignorePropId === id ? [] : [.45];
    const planes = foreignObstacle ? [...own, 1.33] : own;
    const distance = planes.map(z => (z - point.z) / dir.z).find(d => d >= -.00001 && d < range);
    return distance != null ? {distance, point: point.clone().addScaledVector(dir, distance)} : null;
  });
  const a = c.peer(null, null, true), b = c.peer(a.welcome.code, null, true);
  stand(c, a, [0, 0, 0, 0]); stand(c, b, [0, 0, 1.7, 0]);
  const send = (p, action, fields = {}) => p.send('item', {id, action, round: 0, heavy: true, pose: prop(), ...fields});
  send(a, 'grab', {contact: [0, .1, -.15]});
  c.tick();
  assert.equal(a.snapshot.game.items[0].owner, a.welcome.id, 'own baked face cannot prevent an exact visual grab');
  assert.ok(sawExact > 0, 'real owner ID is forwarded to the static collision query');
  assert.equal(a.snapshot.game.items[0].grips.length, 1);
  foreignObstacle = true;
  send(b, 'grab', {contact: [.15, .1, .2]});
  c.tick();
  assert.equal(b.event.reason, 'busy', 'a wall or neighboring piece still prevents an occluded helper grip');
  foreignObstacle = false;
  send(b, 'grab', {contact: [.15, .1, .2]});
  c.tick();
  assert.equal(b.snapshot.game.items[0].grips.length, 2);
  send(a, 'hold', {pose: [.03, 1, .80, 0, 0, 0, 1]});
  c.tick();
  assert.deepEqual(b.snapshot.game.items[0].p, [.03, 1, .80], 'hold validates a prospective pose without losing its exact own-face identity');
});
