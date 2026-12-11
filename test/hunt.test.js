import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Raycaster, Vector3, Scene} from 'three';
import {buildHuntArena} from '../hunt-arena.js';
import {createHuntRound} from '../hunt-round.js';
import {createHuntSession} from '../hunt.js';
import {solvesHuntObjective, withinVoltage} from '../hunt-objectives.js';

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
  const hunt = createHuntSession({
    scene, arena, hit, objectiveSeed: 0, onStatus: value => { status = value; },
    monitor: {root: new Group(), walk() {}, dispose() {}}
  });
  const eye = 1.52;
  const playerPosition = arena.hunterStart.position.clone();
  playerPosition.y += eye;
  const checkpoint = arena.taskNodes[0].position.clone();
  checkpoint.y += eye;
  assert.equal(hunt.taskAt(checkpoint), -1);
  for (let i = 0; i < 175; i++) hunt.update(.06, .06, checkpoint, eye, 0);
  assert.equal(hunt.taskAt(new Vector3(100, eye, 100)), -1);
  assert.equal(hunt.taskAt(checkpoint), 0);
  assert.equal(hunt.repair(checkpoint, 1, [1, 2, 3]), false);
  assert.equal(hunt.repair(checkpoint, 0, [1, 2, 3]), true);
  assert.equal(hunt.repair(checkpoint, 0, [1, 2, 3]), false);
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

test('solo Hunt stations keep a mixed objective set until solved, including when leaving and returning', () => {
  const scene = new Scene();
  const checkpoints = [0, 5, 10].map(x => new Vector3(x, 1.52, 0));
  const taskNodes = checkpoints.map(position => ({position: position.clone().setY(0)}));
  const hunterStart = {position: new Vector3(-30, 0, 0)};
  const arena = {first: hunterStart, hunterStart, taskNodes, nearestNode: () => hunterStart, route: () => []};
  const elsewhere = checkpoints[0].clone().add(new Vector3(0, 0, 3));
  let status;
  const hunt = createHuntSession({scene, arena, hit: () => null, headStart: .03, objectiveSeed: 0,
    monitor: {root: new Group(), walk() {}, dispose() {}},
    onStatus: value => { status = value; }});
  assert.equal(hunt.objectiveAt(checkpoints[0], 0), null, 'head start protects the panels');
  hunt.update(.05, .05, checkpoints[0], 1.52, 0);
  assert.deepEqual(checkpoints.map((position, index) => hunt.objectiveAt(position, index).kind),
    ['sequence', 'balance', 'diagnose']);
  for (const [index, checkpoint] of checkpoints.entries()) {
    const objective = hunt.objectiveAt(checkpoint, index);
    assert.equal(hunt.objectiveAt(elsewhere, index), null);
    assert.equal(hunt.repair(checkpoint, index, [4]), false);
    assert.deepEqual(hunt.objectiveAt(checkpoint, index), objective, 'return keeps the station challenge');
    let solution;
    if (objective.kind === 'sequence') {
      const view = hunt.objectiveAt(checkpoint, index);
      view.sequence.reverse();
      assert.equal(hunt.repair(checkpoint, index, view.sequence), false, 'UI data cannot change the answer');
      solution = objective.sequence;
    } else if (objective.kind === 'balance') {
      solution = Array.from({length: 7}, (_, mask) => [1, 2, 3].filter(n => (mask + 1) & (1 << (n - 1))))
        .find(input => solvesHuntObjective(objective, input));
    } else {
      solution = [objective.readings.findIndex(value => !withinVoltage(value)) + 1];
    }
    assert.ok(solution);
    assert.equal(hunt.repair(elsewhere, index, solution), false);
    assert.equal(hunt.repair(checkpoint, index, solution), true);
    assert.equal(hunt.objectiveAt(checkpoint, index), null, 'completed stations are closed');
  }
  assert.equal(status.result, 'survived');
  assert.deepEqual(status.done, [0, 1, 2]);
  hunt.dispose();
});
