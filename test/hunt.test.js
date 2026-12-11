import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Raycaster, Vector3, Scene} from 'three';
import {buildHuntArena} from '../hunt-arena.js';
import {createHuntRound} from '../hunt-round.js';
import {createHuntSession} from '../hunt.js';

test('the solo round ends at once when the panel quota is met', () => {
  const round = createHuntRound({taskCount: 3, seconds: 10, headStart: 2});
  assert.equal(round.state.phase, 'prep');
  assert.equal(round.complete(0), false);
  round.advance(2, true);
  assert.equal(round.state.phase, 'round');
  assert.equal(round.complete(-1), false);
  assert.equal(round.complete(1), true);
  assert.equal(round.complete(1), false);
  round.complete(0);
  assert.equal(round.state.result, '');
  round.complete(2);
  assert.equal(round.state.result, 'survived');

  const unfinished = createHuntRound({taskCount: 3});
  assert.equal(unfinished.state.seconds, 10);
  unfinished.advance(10);
  unfinished.complete(0);
  unfinished.advance(180);
  assert.equal(unfinished.state.result, 'unfinished');
  const caught = createHuntRound({taskCount: 1, seconds: 10, headStart: 2});
  caught.advance(2);
  caught.advance(.5, true);
  assert.equal(caught.state.result, 'caught');
  assert.equal(caught.complete(0), false);
});

test('routes go around walls and the monitor can catch a stationary player after the head start', () => {
  const scene = new Scene();
  const surface = new MeshBasicMaterial();
  const floor = new Mesh(new PlaneGeometry(38, 38), surface);
  floor.rotation.x = -Math.PI / 2;
  const wall = new Mesh(new BoxGeometry(.16, 2.8, 8), surface);
  wall.position.set(1.95, 1.4, 0);
  scene.add(floor, wall);
  scene.updateMatrixWorld(true);
  const ray = new Raycaster();
  const colliders = [floor, wall];
  const hit = (position, direction, distance) => {
    ray.set(position, direction);
    ray.far = distance;
    return ray.intersectObjects(colliders)[0];
  };

  const arena = buildHuntArena(new Vector3(), hit);
  const acrossWall = arena.nearestNode(new Vector3(2.6, 0, 0));
  const route = arena.route(arena.first, acrossWall);
  assert.ok(route.some(node => Math.abs(node.position.z) > 4));
  assert.ok(arena.taskNodes.length >= 3 && arena.taskNodes.length <= 8);
  assert.ok(arena.taskNodes.every(node => arena.route(arena.first, node).length >= 3));
  assert.ok(!arena.contains(50, 50, 0));

  let status;
  const sparks = [];
  const hunt = createHuntSession({
    scene, arena, hit, onStatus: value => { status = value; },
    onSpark: point => sparks.push(point.toArray()),
    monitor: {root: new Group(), walk() {}, dispose() {}}
  });
  const eye = 1.52;
  const playerPosition = arena.hunterStart.position.clone();
  playerPosition.y += eye;
  const checkpoint = arena.taskNodes[0].position.clone();
  checkpoint.y += eye;
  assert.equal(hunt.taskAt(checkpoint), -1);
  assert.equal(hunt.spark(0), false);
  assert.deepEqual(sparks, []);
  for (let i = 0; i < 175; i++) hunt.update(.06, .06, checkpoint, eye, 0);
  assert.equal(hunt.taskAt(new Vector3(100, eye, 100)), -1);
  assert.equal(hunt.taskAt(checkpoint), 0);
  assert.equal(hunt.spark(-1), false);
  assert.equal(hunt.spark(0), true);
  assert.deepEqual(sparks, [arena.taskNodes[0].position.clone().add(new Vector3(0, .92, 0)).toArray()]);
  assert.equal(hunt.repair(checkpoint, 1), false);
  assert.equal(hunt.repair(checkpoint, 0), true);
  assert.equal(hunt.repair(checkpoint, 0), false);
  // The monitor looks ahead (a 100° cone), so it finds a player who stands still on its patrol loop.
  for (let i = 0; i < 3000 && !hunt.finished; i++) hunt.update(.06, .06, playerPosition, eye, 0);
  assert.equal(status.result, 'caught');
  assert.deepEqual(status.done, [0]);
  hunt.dispose();
  assert.deepEqual(scene.children, colliders);
});

test('navigation follows real treads between overlapping floors without linking through the ceiling', () => {
  const surface = new MeshBasicMaterial();
  const scene = new Scene();
  function slab(width, height, length, x, y, z) {
    const mesh = new Mesh(new BoxGeometry(width, height, length), surface);
    mesh.position.set(x, y - height / 2, z);
    scene.add(mesh);
  }
  slab(28, .2, 25, 0, 0, 0);
  // Upper storey overlaps the lower one, with a stair flight at its edge.
  slab(10, .2, 5, -3, 2.64, 0);
  for (let step = 0; step < 12; step++) {
    slab(.26, (step + 1) * .22, 2, 4.875 - step * .25, (step + 1) * .22, 0);
  }
  scene.updateMatrixWorld(true);
  const ray = new Raycaster();
  function hit(position, direction, distance) {
    ray.set(position, direction);
    ray.far = distance;
    return ray.intersectObjects(scene.children, false)[0];
  }
  const arena = buildHuntArena(new Vector3(), hit);
  assert.ok(arena.contains(-3, 0, 0));
  assert.ok(arena.contains(-3, 0, 2.64));
  assert.ok(!arena.contains(-3, 0, 1.32));
  const upper = arena.nearestNode(new Vector3(-3, 2.64, 0));
  const route = arena.route(arena.first, upper);
  assert.ok(route.some(node => node.position.y > .5 && node.position.y < 2));
  assert.ok(route.every((node, i) => Math.abs(node.position.y - (route[i - 1] ?? arena.first).position.y) < .57));
});

test('the Hall Monitor cannot visually spot a quiet student through a close wall', () => {
  let closed = true;
  const hit = (from, direction, range) => {
    const crossing = (.5 - from.x) / direction.x;
    return closed && crossing > 0 && crossing < range ? {distance: crossing} : null;
  };
  const hunterStart = {position: new Vector3(0, 0, 0)};
  const studentNode = {position: new Vector3(1.2, 0, 0)};
  const arena = {hunterStart, first: hunterStart,
    nearestNode: point => point.x > .5 ? studentNode : hunterStart,
    taskNodes: [hunterStart], route: () => [], clearStep: () => !closed};
  const statuses = [];
  const hunt = createHuntSession({scene: new Scene(), arena, hit, headStart: 0,
    monitor: {root: new Group(), walk() {}, dispose() {}},
    onStatus: status => statuses.push(status)});
  const player = new Vector3(1.2, 1.52, 0);
  const advance = () => { for (let i = 0; i < 14; i++) hunt.update(.0625, .0625, player, 1.52, 0); };
  advance();
  assert.ok(statuses.length > 0);
  assert.equal(statuses.some(status => status.chasing), false, 'being within 1.5m is not visibility through a closed wall');
  closed = false;
  advance();
  assert.equal(statuses.some(status => status.chasing), true, 'the same nearby player can be spotted from the side when unobstructed');
  hunt.dispose();
});

test('the solo Warden only retreats after known pressure, never on proximity through a wall or in cover', () => {
  function setup(blocked, hidden) {
    const hunterStart = {position: new Vector3()};
    const seen = {position: new Vector3(0, 0, -6)};
    const currentHidden = {position: new Vector3(6, 0, 0)};
    const tasks = [{position: new Vector3(-4, 0, 2)}, {position: new Vector3(3, 0, 6)}];
    let retreatGoals = [];
    const arena = {first: hunterStart, hunterStart, taskNodes: tasks,
      nearestNode: point => [hunterStart, seen, currentHidden, ...tasks]
        .reduce((a, b) => b.position.distanceToSquared(point) < a.position.distanceToSquared(point) ? b : a),
      route: (from, to) => { if (tasks.includes(to)) retreatGoals.push(to); return []; }};
    const hunt = createHuntSession({scene: new Scene(), arena, headStart: 0,
      hit: () => blocked ? {distance: 1} : null,
      monitor: {root: new Group(), walk() {}, dispose() {}}, random: () => .5});
    const eye = 1.52;
    const update = (seconds, playerHidden = hidden, feet = seen.position) => {
      for (let i = 0; i < Math.round(seconds * 20); i++) {
        hunt.update(.05, .05, feet.clone().setY(eye), eye, 0, 0, playerHidden);
      }
    };
    return {hunt, update, currentHidden, tasks, goals: () => retreatGoals, clearGoals: () => {retreatGoals = [];}};
  }
  for (const [blocked, hidden] of [[true, false], [false, true]]) {
    const {hunt, update} = setup(blocked, hidden);
    update(30);
    assert.equal(hunt.mode, 'patrol', 'unknown proximity must not change Warden behaviour');
    hunt.dispose();
  }
  const known = setup(false, false);
  known.update(26);
  assert.equal(known.hunt.mode, 'retreat', 'a long genuine chase still earns breathing room');
  known.hunt.dispose();

  const lost = setup(false, false);
  lost.update(24.85);
  assert.equal(lost.hunt.mode, 'chase');
  lost.clearGoals();
  lost.update(.6, true, lost.currentHidden.position);
  assert.equal(lost.hunt.mode, 'retreat');
  assert.equal(lost.goals()[0], lost.tasks[1],
    'retreat goes away from the last sighting, not the current unseen avatar');
  lost.hunt.dispose();
});

test('after losing a student, the solo Warden searches the last seen corridor before side branches', () => {
  const corridor = Array.from({length: 16}, (_, i) => ({position: new Vector3(0, 0, -i)}));
  const detour = {position: new Vector3(3, 0, 0), links: [corridor[0]]};
  const unseen = {position: new Vector3(7, 0, 0), links: []};
  for (const [i, node] of corridor.entries()) {
    node.links = i === 0 ? [detour, corridor[1]] : [corridor[i - 1], corridor[i + 1]].filter(Boolean);
  }
  const currentRoute = [];
  let roll = 0;
  const nearestNode = point => [...corridor, detour, unseen].reduce((a, b) =>
    a.position.distanceToSquared(point) < b.position.distanceToSquared(point) ? a : b);
  const arena = {first: corridor[0], hunterStart: corridor[0], taskNodes: [corridor[15]], nearestNode,
    clearStep: () => true, route: (node, goal) => {
      currentRoute.push(goal);
      if (goal === unseen || node === goal) return [];
      if (goal === detour) return [detour];
      const to = corridor.indexOf(goal), from = corridor.indexOf(node);
      if (from < 0) return [corridor[0]];
      if (to < 0) return [];
      return [corridor[from + Math.sign(to - from)]];
    }};
  const hunt = createHuntSession({scene: new Scene(), arena, hit: () => null, headStart: 0,
    monitor: {root: new Group(), walk() {}, dispose() {}}, random: () => roll});
  const walk = (point, count, hidden) => {
    const eye = 1.62;
    const eyePosition = point.position.clone().setY(eye);
    for (let i = 0; i < count; i++) hunt.update(.05, .05, eyePosition, eye, 0, 0, hidden);
  };
  walk(corridor[15], 15, false);
  assert.equal(hunt.mode, 'chase');
  for (let i = 0; i < 45 && hunt.mode === 'chase'; i++) walk(unseen, 1, true);
  assert.equal(hunt.mode, 'search');
  assert.ok(hunt.monitor.position.z > -14);
  currentRoute.length = 0;
  let reached = false;
  for (let i = 0; i < 110 && hunt.mode === 'search'; i++) {
    walk(unseen, 1, true);
    if (hunt.monitor.position.distanceTo(corridor[15].position) < .01) { reached = true; break; }
  }
  assert.ok(reached, 'follow the known route before dispersing into nearby branches');
  assert.ok(currentRoute.length > 0 && currentRoute.every(node => node === corridor[15]),
    'do not pick routes to the live hidden position or side/backtrack branches en route');
  roll = .99;
  currentRoute.length = 0;
  walk(unseen, 10, true);
  assert.equal(hunt.mode, 'search', 'the six-second search is still active');
  assert.ok(hunt.monitor.position.distanceTo(corridor[15].position) < .01,
    'between local search moves the Warden waits, rather than returning to patrol');
  assert.ok(currentRoute.every(node => node === corridor[15]), 'no patrol routes during idle search');
  walk(unseen, 130, true);
  assert.equal(hunt.mode, 'patrol', 'the search still expires');
  hunt.dispose();
});

test('solo Warden abandons a stuck sound check but accepts a real panel clue and makes progress on an open route', () => {
  const start = {position: new Vector3(0, 0, 0)};
  const length = 9;
  const panel = {position: new Vector3(length, 0, 0)};
  const near = {position: new Vector3(2, 0, 0)};
  const byDistance = [start, near, panel];
  let source;
  const nearestNode = p => {
    source = p.toArray();
    return byDistance.reduce((a, b) =>
      p.distanceToSquared(a.position) < p.distanceToSquared(b.position) ? a : b);
  };
  let blocked = true;
  const arena = {first: start, hunterStart: start, taskNodes: [panel], nearestNode,
    route: (from, to) => from === to ? [] : [to]};
  const hunt = createHuntSession({scene:new Scene(), arena, headStart:0,
    hit: () => blocked ? {distance: .2} : null, monitor: {root:new Group(), walk(){}, dispose(){}}});
  const safe = new Vector3(-4, 1.62, 0);
  const run = (elapsed, player = safe, speed = 0, hidden = true) => {
    for (let i = 0; i < Math.round(elapsed / .05); i++) hunt.update(.05, .05, player, 1.62, speed, 0, hidden);
  };
  run(.4, near.position.clone().setY(1.62), 4.3, true);
  assert.equal(hunt.mode, 'patrol', 'covered animation is not audible running');
  assert.equal(hunt.noise(near.position, 8), true);
  run(2.15);
  assert.equal(hunt.mode, 'patrol', 'blocked sound check expires');
  assert.deepEqual(hunt.monitor.position.toArray(), [0, 0, 0]);
  blocked = false;
  assert.equal(hunt.panelLidNoise(safe, 0), false, 'an invalid interaction emits no sound');
  assert.equal(hunt.panelLidNoise(panel.position.clone().setY(1.62), 0), false, 'lid has its own range, not the player sound radius');
  assert.equal(hunt.noise(panel.position, 12), true);
  run(2.2);
  assert.equal(hunt.mode, 'check', 'legitimate long routes do not expire while progressing');
  run(2.0);
  assert.equal(hunt.mode, 'search', 'search begins only after actual arrival at the sound');
  assert.ok(hunt.monitor.position.distanceTo(panel.position) < .01);
  assert.equal(hunt.panelLidNoise(new Vector3(length + .4, 1.62, 0), 0), true);
  assert.deepEqual(source, [length, .92, 0], 'accepted clue stays at the box, not the student');
  hunt.dispose();
});

test('the solo Warden leaves a blocked patrol leg for a different reachable checkpoint', () => {
  const start = {position: new Vector3()};
  const east = {position: new Vector3(4, 0, 0)};
  const west = {position: new Vector3(-4, 0, 0)};
  const wanted = [];
  const arena = {first: start, hunterStart: start, taskNodes: [east, west],
    nearestNode: p => p.x > .5 ? east : p.x < -.5 ? west : start,
    route: (from, to) => { if (from === to) return []; wanted.push(to); return [to]; }};
  const hunt = createHuntSession({scene: new Scene(), arena, headStart: 0,
    hit: (p, dir) => p.y < 1 && p.x >= 0 && dir.x > .99 ? {distance:.1} : null,
    monitor: {root:new Group(), walk(){}, dispose(){}}});
  for (let i = 0; i < 75; i++) hunt.update(.05, .05, new Vector3(8, 1.62, 0), 1.62, 0, 0, true);
  assert.equal(wanted[0], east, 'the first leg was attempted');
  assert.ok(wanted.includes(west), 'another authored checkpoint is tried after stalling');
  assert.ok(hunt.monitor.position.x < -.5, 'the alternate leg is traversed');
  assert.equal(hunt.mode, 'patrol');
  hunt.dispose();
});
