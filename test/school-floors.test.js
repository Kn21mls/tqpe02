import assert from 'node:assert/strict';
import test from 'node:test';
import {floorKind} from '../school-floors.js';

test('every floor of v108 is known by its kind', () => {
  for (const name of ['floor_f2', 'floor_f2 · V104 • Линолеум', 'NIS2  |  floor', 'NIS2  |  rose', 'NIS2  |  taupe']) assert.equal(floorKind(name), 'floor_f2');
  assert.equal(floorKind('floor_f1 · V104 • Плитка'), 'floor_f1');
  assert.equal(floorKind('room_305_floor'), 'room_305_floor');
  assert.equal(floorKind('NIS2  |  lamp'), 'NIS2  |  lamp');
});
