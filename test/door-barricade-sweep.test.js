import {strict as assert} from 'node:assert';
import {test} from 'node:test';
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
