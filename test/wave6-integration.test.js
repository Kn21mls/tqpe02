import assert from 'node:assert/strict';
import test from 'node:test';
import {Vector3} from 'three';
import {createRoomHub} from '../room-hub.js';
import {createArenaRoomRules} from '../room-arena.js';

test('Chaos relay, Grip 2 and acknowledged Ragdoll recovery coexist without changing legacy capability', () => {
  const mapVersion = '3'.repeat(64);
  let time = 1000;
  const nodes = Array.from({length: 12}, (_, i) => ({position: new Vector3(0, 0, i * 1.3)}));
  const arena = {
    nodes, hunterStart: {position: new Vector3(4, 0, 0)},
    taskNodes: [nodes[1], nodes[4], nodes[7]], contains: (x, z) => Math.abs(x) < 20 && Math.abs(z) < 20,
  };
  const cast = (point, direction, range) => direction.y === -1 && point.y <= range
    ? {point: new Vector3(point.x, 0, point.z)} : null;
  const hub = createRoomHub({mapVersion, modes: {chaos: createArenaRoomRules('chaos', arena, cast)}, now: () => time});
  function join(code, grip2) {
    const frames = [];
    const socket = {readyState: 1, bufferedAmount: 0, send(data) { frames.push(JSON.parse(data)); }, close() {}};
    const send = (type, data = {}) => hub.receive(socket, {type, ...data});
    send('enter', {mode: 'chaos', version: mapVersion, code, ...(grip2 ? {grip2:true} : {})});
    return {send, code: frames.find(f => f.type === 'welcome').code,
      game: () => frames.findLast(f => f.type === 'snapshot').game};
  }
  const host = join(undefined, true);
  const legacy = join(host.code, false);
  const tick = (ms = 50) => { time += ms; hub.tick(); };
  function start(round) {
    host.send('start', {round: round - 1});
    for (const peer of [host, legacy]) peer.send('ready', {round});
    tick();
    tick(3010);
  }
  start(1);
  assert.equal(host.game().grip2, true);
  assert.equal(legacy.game().grip2, undefined);
  assert.equal(host.game().chaosCheckpoint, undefined);
  tick(60_000);
  start(2);
  for (const peer of [host, legacy]) {
    assert.equal(peer.game().chaosCheckpoint, 0);
    assert.deepEqual(peer.game().done, [1, 2]);
    assert.equal(peer.game().myFall, null);
  }
  assert.equal(host.game().grip2, true);
  assert.equal(legacy.game().grip2, undefined);
  legacy.send('panel', {round: 2, index: 0});
  tick();
  assert.equal(legacy.game().chaosCheckpoint, 1);
  assert.equal(host.game().chaosCheckpoint, 0);
});
