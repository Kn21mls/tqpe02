import test from 'node:test';
import assert from 'node:assert/strict';
import {furnitureGripWalkSpeed} from '../furniture-grip.js';
import {propProfiles} from '../school-props.js';

test('a heavy sofa slows the player more than a heavy desk, with safe gait bounds', () => {
  const desk = propProfiles.find(p => p.id === 'desk').mass({x: 1.8, z: 1});
  const sofa = propProfiles.find(p => p.id === 'sofa').mass();
  assert.ok(furnitureGripWalkSpeed(desk) > furnitureGripWalkSpeed(sofa));
  assert.equal(furnitureGripWalkSpeed(sofa), 1.05);
  assert.equal(furnitureGripWalkSpeed(10_000), .72);
  assert.equal(furnitureGripWalkSpeed(desk), 1.17);
  assert.equal(furnitureGripWalkSpeed(NaN), furnitureGripWalkSpeed(sofa));
});
