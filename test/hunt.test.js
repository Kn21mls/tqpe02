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
  const surface = new MeshBasicMaterial({name: 'wall_int'});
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

  const arena = buildHuntArena(new Vector3(), hit, {siteSpacing: 2});
  const acrossWall = arena.nearestNode(new Vector3(2.6, 0, 0));
  const route = arena.route(arena.first, acrossWall);
  assert.ok(route.some(node => Math.abs(node.position.z) > 4));
  // Panels hang on the wall, next to a reachable cell.
  assert.ok(arena.sites.length >= 3 && arena.sites.every(site => site.mounted && Math.abs(Math.abs(site.position.x) - 1.95) < .2));
  assert.ok(arena.sites.every(site => site.node === arena.first || arena.route(arena.first, site.node).length > 0));
  assert.ok(!arena.contains(50, 50, 0));

  let status;
  const hunt = createHuntSession({
    scene, arena, hit, onStatus: value => { status = value; },
    monitor: {root: new Group(), walk() {}, dispose() {}}
  });
  const eye = 1.52;
  const playerPosition = arena.hunterStart.position.clone();
  playerPosition.y += eye;
  const checkpoint = arena.sites[0].node.position.clone();
  checkpoint.y += eye;
  assert.equal(hunt.taskAt(checkpoint), -1);
  for (let i = 0; i < 175; i++) hunt.update(.06, .06, checkpoint, eye, 0);
  assert.equal(hunt.taskAt(new Vector3(100, eye, 100)), -1);
  assert.equal(hunt.taskAt(checkpoint), 0);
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
