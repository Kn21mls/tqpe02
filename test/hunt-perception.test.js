import assert from 'node:assert/strict';
import test from 'node:test';
import {Group, Scene, Vector3} from 'three';
import {canHearHuntNoise} from '../hunt-perception.js';
import {createHuntSession} from '../hunt.js';

function room() {
  const node = (x, z) => ({position: new Vector3(x, 0, z), links: []});
  const a = node(0, 0), b = node(0, -2), c = node(2, -2), d = node(2, 0);
  a.links = [b]; b.links = [a, c]; c.links = [b, d]; d.links = [c];
  const nodes = [a, b, c, d];
  const nearestNode = pos => nodes.reduce((near, next) =>
    near.position.distanceToSquared(pos) <= next.position.distanceToSquared(pos) ? near : next);
  let doorClosed = true;
  const hit = (from, dir, range) => {
    const rayDistance = (1 - from.x) / dir.x;
    return rayDistance > 0 && rayDistance < range && (doorClosed || from.z + dir.z * rayDistance > -1)
      ? {distance: rayDistance} : null;
  };
  const clear = (from, to) => {
    const distance = to.distanceTo(from);
    return distance < .001 || !hit(from, to.clone().sub(from).normalize(), distance);
  };
  const arena = {
    hunterStart: a, first: a, taskNodes: [a], nearestNode,
    clearStep: clear, route: (from, to) => nodes.slice(from && nodes.indexOf(from) + 1, nodes.indexOf(to) + 1),
  };
  return {a, b, c, d, arena, clear, hit, open: () => { doorClosed = false; }};
}

test('an acoustic clue is blocked by a closed portal and pays for its actual detour', () => {
  const {a, d, arena, clear, open} = room();
  const hear = radius => canHearHuntNoise({arena, listener: a.position, source: d.position, radius, clearSegment: clear});
  assert.equal(hear(Infinity), false);
  assert.equal(hear(12), false);
  open();
  assert.equal(hear(5), false);
  assert.equal(hear(7), true);
});

test('a cue starts an investigation, but concealed motion never starts or updates it', () => {
  const {arena, hit, d, open} = room();
  const hunt = createHuntSession({scene: new Scene(), arena, hit, headStart: 0,
    monitor: {root: new Group(), walk() {}, dispose() {}}, random: () => 0});
  const student = d.position.clone().setY(1.62);
  const update = (steps, speed) => {
    for (let i = 0; i < steps; i++) hunt.update(.0625, .0625, student, 1.62, speed, 0, true);
  };
  update(16, 6);
  assert.equal(hunt.mode, 'patrol');
  assert.equal(hunt.noise(d.position, 12), false);
  open();
  update(16, 6);
  assert.equal(hunt.mode, 'patrol');
  assert.equal(hunt.noise(d.position, 12), true);
  assert.equal(hunt.mode, 'check');
  student.set(40, 1.62, 40);
  update(96, 6);
  assert.notEqual(hunt.mode, 'chase');
  hunt.dispose();
});

test('new sight supersedes older sounds, but a sound after losing sight remains a clue', () => {
  function loss(newSound) {
    const {arena, hit, b, d, open} = room();
    open();
    const hunt = createHuntSession({scene: new Scene(), arena, hit, headStart: 0,
      monitor: {root: new Group(), walk() {}, dispose() {}}, random: () => 0});
    const student = b.position.clone().setY(1.62);
    const step = (count, hidden) => {
      for (let n = 0; n < count; n++) hunt.update(0, .125, student, 1.62, 0, 0, hidden);
    };
    assert.equal(hunt.noise(d.position, 12), true);
    step(6, false);
    assert.equal(hunt.mode, 'chase');
    student.set(30, 1.62, 30);
    step(2, true);
    if (newSound) assert.equal(hunt.noise(d.position, 12), true);
    step(22, true);
    const mode = hunt.mode;
    hunt.dispose();
    return mode;
  }
  assert.equal(loss(false), 'search', 'a stale cue should not distract the Warden from a later sighting');
  assert.equal(loss(true), 'check', 'a confirmed sound after losing sight remains a usable clue');
});
