import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, Group, Mesh, MeshBasicMaterial, Raycaster, Scene, Vector3} from 'three';
import {createClearStep, createNavigationArena} from '../hunt-arena.js';
import {createHuntSession} from '../hunt.js';

// Half-metre links, with an optional side aisle and an object that moved
// after the walkable graph was built. The AI sees the same live rays as solo.
function corridor(t, {aisle = false, high = false, low = false, beam = false, hz = 60, nearbyCovers} = {}) {
  const nodes = [];
  function make(x, z) {
    const node = {x, z, position: new Vector3(x / 2, 0, z / 2), links: []};
    nodes.push(node);
    return node;
  }
  function link(line) {
    for (let i = 1; i < line.length; i++) {
      line[i - 1].links.push(line[i]);
      line[i].links.push(line[i - 1]);
    }
  }
  const centre = Array.from({length: 13}, (_, i) => make(0, -i));
  link(centre);
  if (aisle) link([centre[2], make(1, -2), make(2, -2), make(2, -3),
    make(2, -4), make(1, -4), centre[4]]);

  const height = beam ? .23 : high ? 2.4 : low ? .55 : 1.05;
  const obstacle = new Mesh(new BoxGeometry(.8, height, .15), new MeshBasicMaterial());
  obstacle.position.set(0, beam ? 1.55 : height / 2, -1.25);
  obstacle.updateMatrixWorld();
  obstacle.visible = false;
  const ray = new Raycaster();
  const hit = (p, d, far) => {
    if (!obstacle.visible) return null;
    ray.set(p, d);
    ray.far = far;
    return ray.intersectObject(obstacle)[0];
  };
  const start = centre[0], end = centre.at(-1);
  const arena = createNavigationArena(start.position, nodes, start, start, [end], createClearStep(hit));
  const routes = [], events = [], trail = [];
  const route = arena.route;
  arena.route = (from, to) => { routes.push(to); return route(from, to); };
  const hunt = createHuntSession({
    scene: new Scene(), arena, hit, headStart: 0, random: () => .99, nearbyCovers,
    layout: [{mounted: true, position: end.position.clone().setY(1.25), yaw: 0}],
    monitor: {root: new Group(), walk() {}, dispose() {}},
    onNavigation: event => events.push(event),
  });
  t.after(() => { hunt.dispose(); obstacle.geometry.dispose(); obstacle.material.dispose(); });
  const student = end.position.clone().setY(1.62);
  function tick(seconds, hidden = false) {
    for (let n = 0; n < Math.round(seconds * hz) && !hunt.finished; n++) {
      const before = hunt.monitor.position.clone();
      hunt.update(1 / hz, 1 / hz, student, 1.62, 0, 0, hidden);
      assert.ok(before.distanceTo(hunt.monitor.position) <= 4.6 / hz + 1e-5, 'no teleport between graph links');
      trail.push({mode: hunt.mode, ...hunt.monitor.position});
    }
  }
  return {hunt, tick, obstacle, student, trail, routes, events, arena};
}

test('a visible runner behind furniture is approached via real side links without waiting for loss of sight', t => {
  const {hunt, tick, obstacle, trail, events} = corridor(t, {aisle: true});
  tick(.5);
  assert.equal(hunt.mode, 'chase');
  obstacle.visible = true;
  tick(3);
  assert.ok(trail.some(p => p.mode === 'chase' && p.x > .9 && p.z < -1.25), 'used a real bypass while chasing');
  assert.ok(trail.every(p => Math.abs(p.z + 1.25) >= .075 || p.x > .4), 'did not cut through the obstruction');
  assert.ok(trail.some(p => p.z < -5), 'closed the remaining distance to the witnessed student');
  assert.ok(events.some(e => e.reason === 'bypass'));
});

test('a low moving barrier below the old waist ray stops an investigation and a free path resumes it', t => {
  const {hunt, tick, obstacle, student, trail} = corridor(t, {low: true});
  assert.equal(hunt.noise(student.clone().setY(0), 12), true);
  obstacle.visible = true;
  tick(1.2, true);
  assert.ok(trail.every(p => p.z > -1.18), 'no shin-height crossing on a stale edge');
  obstacle.visible = false;
  tick(3, true);
  assert.ok(hunt.monitor.position.z < -5.8, 'a moved barricade is not a permanent block');
});

test('sealed pursuit is bounded, never crosses the barricade and stays responsive when it moves', t => {
  const {tick, obstacle, routes, trail, hunt} = corridor(t);
  obstacle.visible = true;
  tick(12);
  assert.ok(routes.length <= 48, 'at most four global route requests/sec: ' + routes.length);
  assert.ok(trail.every(p => p.z > -1.18));
  obstacle.visible = false;
  tick(4);
  assert.ok(hunt.monitor.position.z < -5);
});

test('an observed locker behind a newly closed barrier cannot keep the monitor in pursuit forever', t => {
  const {hunt, tick, obstacle, student, trail, events} = corridor(t, {high: true});
  const spot = {entry: student.clone(), inside: student.clone().add(new Vector3(0, 0, -.2))};
  assert.equal(hunt.witnessCover(spot, student, 1.62), true);
  obstacle.visible = true;
  tick(12, true);
  assert.ok(trail.some(p => p.mode === 'search'), 'checks the last reachable side of the obstruction');
  assert.equal(hunt.mode, 'patrol');
  assert.equal(hunt.capturing, false);
  assert.ok(trail.every(p => p.z > -1.18));
  assert.ok(events.some(e => e.reason === 'cover-blocked'));
});

test('a clear witnessed entry still leads to capture while a hidden one never does', t => {
  for (const visible of [true, false]) {
    const {hunt, tick, obstacle, student} = corridor(t, {high: true});
    const spot = {entry: student.clone(), inside: student.clone().add(new Vector3(0, 0, -.2))};
    obstacle.visible = !visible;
    assert.equal(hunt.witnessCover(spot, student, 1.62), visible);
    obstacle.visible = false;
    tick(4, true);
    assert.equal(hunt.finished, visible, 'only an actually observed entry permits capture');
  }
});

test('a target cutting behind cover between sight samples cannot steer the close-range intercept', t => {
  function run(side) {
    const {hunt, tick, obstacle, student} = corridor(t, {beam: true});
    student.z = -2.7;
    tick(25 / 60);
    assert.equal(hunt.mode, 'chase');
    obstacle.visible = true;
    student.x = side * .38;
    tick(2 / 60);
    return hunt.monitor.position.toArray();
  }
  assert.deepEqual(run(-1), run(1));
});

test('the graph edge does not protect a student or witnessed locker in reach, or allow a step into the void', t => {
  for (const locker of [false, true]) for (const offset of [.5, .75, 2]) {
    const {hunt, tick, student, trail, arena} = corridor(t);
    student.z -= offset;
    if (locker) {
      const spot = {entry: student.clone(), inside: student.clone().add(new Vector3(0, 0, -.2))};
      assert.equal(hunt.witnessCover(spot, student, 1.62), true);
    }
    tick(5, locker);
    assert.equal(hunt.finished, offset < 1, 'locker=' + locker + ', offset=' + offset);
    assert.ok(trail.every(p => arena.contains(p.x, p.z, p.y)), 'every step remains supported');
  }
});

test('a mounted station steers patrol to its approach but only guides a player along known links', t => {
  const start = {position: new Vector3()}, approach = {position: new Vector3(1, 0, 0)};
  const goals = [];
  const arena = {first: start, hunterStart: start, taskNodes: [start], nearestNode: () => start,
    route: (from, to) => { goals.push(to); return [to]; }};
  let next = approach, status;
  const hunt = createHuntSession({
    scene: new Scene(), arena, headStart: 0, hit: () => null,
    layout: [{mounted: true, position: new Vector3(0, 1.25, -4), yaw: 0, approach, toward: () => next}],
    monitor: {root: new Group(), walk() {}, dispose() {}}, onStatus: state => { status = state; },
  });
  t.after(() => hunt.dispose());
  const tick = () => hunt.update(.05, .05, new Vector3(0, 1.62, 0), 1.62, 0, 0, true);
  tick();
  assert.equal(goals[0], approach);
  assert.equal(status.stations[0].arrow, '→');
  next = undefined;
  for (let i = 0; i < 5; i++) tick();
  assert.equal(status.stations[0].arrow, '');
  assert.equal(status.stations[0].distance, 4);
});

test('a thrown impact leads to the audible landing, ignores follow-up noise and never breaks a visible chase', t => {
  const {hunt, tick, trail, arena} = corridor(t);
  assert.equal(hunt.thrownImpact(new Vector3(30,0,0), 1), false);
  assert.equal(hunt.thrownImpact(new Vector3(0,0,-2), .6), true);
  assert.equal(hunt.thrownImpact(new Vector3(0,0,-5), .8), false);
  assert.equal(hunt.noise(arena.first.position, 12), false);
  tick(1.1, true);
  assert.ok(trail.some(p => p.mode === 'check' && p.z <= -1.8));
  assert.ok(trail.every(p => p.z >= -2.1), 'no switch to the second sound or hidden student');
  tick(.8);
  assert.equal(hunt.mode, 'chase');
  assert.equal(hunt.thrownImpact(new Vector3(0,0,-1), 1), false);
});

test('search probes a nearby visible cover at the clue, not the hidden player position', t => {
  const probed = [];
  const entry = new Vector3(0, 1.62, -3.5);
  const {hunt, tick, trail} = corridor(t, {nearbyCovers: point => {
    probed.push(point.clone());
    return [{entry}, {entry:new Vector3(0,5.2,-2)}];
  }});
  assert.equal(hunt.thrownImpact(new Vector3(0,0,-2), .7), true);
  tick(4, true);
  assert.equal(probed.length, 1);
  assert.equal(probed[0].z, -2);
  assert.ok(trail.some(p => p.mode === 'search' && p.z < -3.3), 'walks to the nearby entrance');
  assert.equal(hunt.finished, false, 'a clue cannot reveal or capture a hidden player');
});
