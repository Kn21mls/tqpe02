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

test('a crouched Solo opening keeps the same panel interaction but only carries to a nearby Warden', () => {
  const panel = {position: new Vector3(5, 0, 0)};
  for (const [distance, quiet, hears] of [[5, false, true], [5, true, false], [2, true, true]]) {
    const start = {position: new Vector3(5 - distance, 0, 0)};
    const arena = {first:start, hunterStart:start, taskNodes:[panel], nearestNode:() => panel,
      route: (from, to) => from === to ? [] : [to]};
    const hunt = createHuntSession({scene:new Scene(), arena, headStart:0, hit:() => null,
      monitor:{root:new Group(), walk(){}, dispose(){}}});
    const player = new Vector3(5, quiet ? .92 : 1.62, .5);
    assert.equal(hunt.taskAt(player), 0);
    assert.equal(hunt.panelLidNoise(player, 0, quiet), hears);
    assert.equal(hunt.mode, hears ? 'check' : 'patrol');
    hunt.dispose();
  }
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

test('solo Warden follows a live detour after losing sight, but stops at sealed furniture', () => {
  function play({sealed = false, hiddenX = 9} = {}) {
    const corridor = Array.from({length: 13}, (_, z) => ({position: new Vector3(0, 0, -z), links: []}));
    const bypass = [6,7,8,9,10,11,12].map(z => ({position:new Vector3(1.3, 0, -z), links: []}));
    const all = [...corridor, ...bypass];
    const join = (a,b) => { a.links.push(b); b.links.push(a); };
    corridor.slice(1).forEach((node, i) => join(corridor[i], node));
    const detour = [corridor[6], ...bypass, corridor[12]];
    detour.slice(1).forEach((node,i) => join(detour[i], node));
    const bestNode = p => all.reduce((a,b) =>
      a.position.distanceToSquared(p) <= b.position.distanceToSquared(p) ? a : b);
    const arena = {first:corridor[0], hunterStart:corridor[0], taskNodes:[corridor[12]], nearestNode:bestNode,
      clearStep: () => false, route(from, to) {
        const parent = new Map([[from, null]]), queue = [from];
        for (const node of queue) {
          if (node === to) {
            const route = [];
            for (let step = to; step !== from; step = parent.get(step)) route.push(step);
            return route.reverse();
          }
          for (const next of node.links) if (!parent.has(next)) { parent.set(next,node); queue.push(next); }
        }
        return [];
      }};
    let placed = false;
    const rail = new Mesh(new BoxGeometry(sealed ? 8 : 1.25, .95, .20), new MeshBasicMaterial());
    rail.position.set(0, .675, -6.55);
    rail.updateMatrixWorld();
    const ray = new Raycaster();
    const hit = (from, direction, range) => {
      if (!placed) return null;
      ray.set(from, direction);
      ray.far = range;
      return ray.intersectObject(rail)[0];
    };
    const trail = [];
    const hunt = createHuntSession({scene:new Scene(), arena, hit, headStart:0, random:() => .99,
      monitor: {root:new Group(), walk(){}, dispose(){}}});
    const eye = 1.62, player = corridor[12].position.clone().setY(eye);
    for (let i = 0; i < 14; i++) hunt.update(.05,.05,player,eye,0);
    assert.equal(hunt.mode, 'chase');
    placed = true;
    const hidden = new Vector3(hiddenX, eye, 3);
    for (let i = 0; i < 140; i++) {
      hunt.update(.05,.05,hidden,eye,0,0,true);
      trail.push({mode:hunt.mode, p:hunt.monitor.position.toArray()});
    }
    hunt.dispose();
    rail.geometry.dispose();
    rail.material.dispose();
    return trail;
  }
  const around = play();
  assert.deepEqual(play({hiddenX: -9}), around, 'hidden player location cannot steer the movement after loss');
  const afterWall = around.filter(({mode,p}) => mode === 'search' && p[2] < -6.35 && p[2] > -6.75);
  assert.ok(afterWall.length && afterWall.every(({p}) => p[0] > .625), 'cross the barrier plane only through the bypass');
  assert.ok(around.some(({mode,p}) => mode === 'search' && p[2] < -11.8), 'return to the last real sighting');
  const blocked = play({sealed:true});
  assert.ok(blocked.some(({mode}) => mode === 'search'));
  assert.ok(blocked.every(({p}) => p[2] >= -6.45), 'never cross a sealed scene');
});

test('solo Warden branches from a real heard cue without retrying blocked or already inspected alcoves', () => {
  const start = {position: new Vector3(), links: []};
  const blocked = {position: new Vector3(1.2,0,0), links:[start]};
  const near = {position: new Vector3(-1.2,0,0), links:[start]};
  const next = {position: new Vector3(0,0,1.2), links:[start]};
  const distant = {position: new Vector3(0,0,3.8), links:[next]};
  start.links.push(blocked,near,next);
  next.links.push(distant);
  const arena = {first:start, hunterStart:start, taskNodes:[start],
    nearestNode:() => start, route:() => []};
  const hit = (from, direction, range) =>
    Math.abs(from.z) < .1 && direction.x > .99 && from.x < .5 && (from.x + range) > .5 ? {distance:.5} : null;
  const trail = [], player = new Vector3(5,1.62,0);
  const hunt = createHuntSession({scene:new Scene(), arena, hit, headStart:0, random:() => 0,
    monitor:{root:new Group(), walk(){}, dispose(){}}});
  hunt.update(.05,.05,player,1.62,0,0,true);
  assert.equal(hunt.noise(start.position, 8), true);
  for (let i = 0; i < 115; i++) {
    hunt.update(.05,.05,player,1.62,0,0,true);
    trail.push(hunt.monitor.position.toArray());
  }
  assert.ok(trail.some(p => p[0] === -1.2));
  assert.equal(trail.filter((p,i) => p[0] === -1.2 && trail[i-1]?.[0] !== -1.2).length, 1);
  assert.ok(trail.some(p => p[2] === 1.2));
  assert.ok(trail.every(p => p[0] <= 0 && p[2] <= 1.2), 'stay on reachable nearby branches');
  hunt.dispose();
});

test('the solo monitor scans the sound source and does not track movement behind a floor', () => {
  const start = {position:new Vector3(),links:[]};
  const arena = {first:start,hunterStart:start,taskNodes:[start],nearestNode:()=>start,route:()=>[]};
  const root = new Group(), turns = [];
  const hunt = createHuntSession({scene:new Scene(), arena, headStart:0, hit:()=>({distance:.1}),
    random:()=>1, monitor:{root,walk(dt, step, angle) {
      assert.equal(step,0);
      root.rotation.y=angle;
      turns.push(angle);
    },dispose(){}}});
  const run = n => {
    for (let i=0;i<n;i++) hunt.update(.05,.05,new Vector3(-4,5.62,1),1.62,4.5);
  };
  run(1);
  assert.equal(hunt.noise(new Vector3(0,4,0),12),false);
  assert.equal(hunt.noise(new Vector3(7,0,0),9),false);
  assert.equal(hunt.noise(new Vector3(2,0,0),9),true);
  run(62);
  assert.equal(hunt.mode,'search');
  assert.ok(Math.max(...turns)>1 && Math.min(...turns)<-1);
  assert.deepEqual(root.position.toArray(),[0,0,0]);
  hunt.dispose();
});

test('a heard closing door gets one delayed inspection from reach, never through another barrier', () => {
  const start = {position:new Vector3(), links:[]};
  const arena = {first:start, hunterStart:start, taskNodes:[start], nearestNode:()=>start, route:()=>[]};
  const hinge = new Group(), leaf = new Mesh(new BoxGeometry(1,2,.04),new MeshBasicMaterial());
  hinge.add(leaf);
  leaf.geometry.computeBoundingBox();
  hinge.userData.leafBounds = leaf.geometry.boundingBox;
  hinge.position.set(0,1,-1.2);
  let barrier = false, attempts = 0;
  const wall = new Group();
  const hunt = createHuntSession({scene:new Scene(),arena,headStart:0,
    hit:()=>({object:barrier ? wall : leaf}), openDoor:h=>{assert.equal(h,hinge);attempts++;},
    monitor:{root:new Group(), walk(){},dispose(){}}});
  const tick = frames => {
    for (let i=0;i<frames;i++) hunt.update(.05,.05,new Vector3(3,1.62,1),1.62,0,0,true);
  };
  tick(1);
  hunt.doorSound(hinge,hinge.position,true);
  tick(12);
  assert.equal(attempts,0);
  tick(52);
  assert.equal(attempts,1,'a barricade cannot be spammed');
  barrier = true;
  hunt.doorSound(hinge,hinge.position,true);
  tick(120);
  barrier = false;
  tick(20);
  assert.equal(attempts,1,'an expired cue cannot reveal the door');
  hunt.dispose();
  leaf.geometry.dispose();leaf.material.dispose();
});
