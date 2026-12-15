import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {Matrix4, Vector3} from 'three';
import {createSchoolInteractions} from '../room-school.js';

test('an intermediate barricade stops the opening swing, not the clear side or closing', () => {
  const key = 'hall';
  const door = {key, center: [.75, 1, 0],
    matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    min: [0, 0, -.02], max: [1.5, 2, .02]};
  const school = createSchoolInteractions({doors: [door]}, () => null);
  const player = {id: 'host', pose: [.65, 0, -.8, 0]};
  const id = 'chair_wood#barricade';
  // 1.2 m from the hinge at 45°, clear of both the closed and 90° leaf.
  const position = 1.2 * Math.SQRT1_2;
  const game = {items: new Map([[id, {id, state: 'push', p: [position, .45, -position]}]])};
  const toggle = (side, time) => school.command(game, player, {type: 'door', key, side}, time, true);
  assert.equal(toggle(1, 200), false);
  assert.deepEqual(school.snapshot(game).doorsOpen, []);
  assert.equal(toggle(-1, 400), true);
  assert.deepEqual(school.snapshot(game).doorsOpen, [[key, -1]]);
  assert.equal(toggle(-1, 600), true);
  assert.deepEqual(school.snapshot(game).doorsOpen, []);
  game.items.get(id).state = 'held';
  assert.equal(toggle(1, 800), true);
});

test('the continuous sweep catches a narrow contact between samples for either opening side', () => {
  const door = {key: 'wide', center: [1, 1, 0],
    matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    min: [0, 0, -.01], max: [2, 2, .01]};
  const school = createSchoolInteractions({doors: [door]}, () => null);
  const player = {id: 'host', pose: [1, 0, -.8, 0]};
  const id = 'small_prop#barricade';
  // At 7.5 degrees, the prop is outside the expanded box at both 0 and 15 degrees.
  const angle = Math.PI / 24;
  let time = 200;
  for (const side of [-1, 1]) {
    const game = {items: new Map([[id, {id, state: 'idle', p: [2 * Math.cos(angle), .45, -side * 2 * Math.sin(angle)]}]])};
    const toggle = direction => school.command(game, player, {type: 'door', key: door.key, side: direction}, time += 200, true);
    assert.equal(toggle(side), false, 'a prop between angular samples blocks opening');
    assert.deepEqual(school.snapshot(game).doorsOpen, []);
    assert.equal(toggle(-side), true, 'the opposite arc must stay clear');
    assert.equal(toggle(-side), true, 'closing is still allowed');
    game.items.get(id).p[1] = 2.5;
    assert.equal(toggle(side), true, 'a prop above the leaf must not create a barricade');
  }
});

test('the shipped map door fixture catches contact before the first old sample', () => {
  // Packed v6dc2485afc94, leaf 5148:361:8410. Copy the sidecar bounds
  // so this test can also run on the standalone draft PR without sidecars.
  const door = {key: '5148:361:8410',
    center: [51.8984375, 4.63427734375, 84.09765625],
    matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 51.4765625, 3.6083984375, 84.09765625, 1],
    min: [0, 0, -.01953125], max: [.84375, 2.0517578125, .01953125]};
  const school = createSchoolInteractions({doors: [door]}, () => null);
  const id = 'small_prop#barricade';
  const angle = Math.PI / 180;
  const distance = door.max[0] + .196;
  const p = new Vector3(distance * Math.cos(angle), .45, -distance * Math.sin(angle))
    .applyMatrix4(new Matrix4().fromArray(door.matrix)).toArray();
  const player = {id: 'host', pose: [door.center[0], door.center[1] - 1, door.center[2], 0]};
  const game = {items: new Map([[id, {id, state: 'idle', p}]])};
  assert.equal(school.command(game, player, {type: 'door', key: door.key, side: 1}, 200, true), false);
  assert.deepEqual(school.snapshot(game).doorsOpen, []);
});

test('closing checks the stored arc and blocks both leaves before mutating either', () => {
  const leaf = (key, x, pair) => ({key, center: [x + .75, 1, 0], pair,
    matrix: new Matrix4().makeTranslation(x, 0, 0).toArray(), min: [0, 0, -.02], max: [1.5, 2, .02]});
  for (const paired of [false, true]) for (const side of [-1, 1]) {
    const doors = paired ? [leaf('a', 0, 'b'), leaf('b', 1.5, 'a')] : [leaf('a', 0)];
    const school = createSchoolInteractions({doors}, () => null);
    const player = {id: 'host', pose: [1, 0, -1, 0]}, game = {items: new Map()};
    const toggle = (sign, time) => school.command(game, player, {type: 'door', key: 'a', side: sign}, time, true);
    assert.equal(toggle(side, 200), true);
    const opened = school.snapshot(game);
    // After opening, furniture arrives halfway through the return path. The
    // client is now on the other side; its proposed sign must be ignored.
    const id = 'chair_wood#barricade';
    const p = [paired ? 2.3 : .8, .45, (paired ? side : -side) * .8];
    game.items.set(id, {id, state: paired ? 'push' : 'idle', p});
    assert.equal(toggle(-side, 400), false, 'the open leaf must not close through a prop');
    assert.deepEqual(school.snapshot(game), opened, 'no partial close or revision bump');
    p[2] *= -1;
    assert.equal(toggle(-side, 600), true, 'a prop across the closed plane does not block the return');
    assert.deepEqual(school.snapshot(game), {schoolRevision: 2, doorsOpen: []});
  }
});
