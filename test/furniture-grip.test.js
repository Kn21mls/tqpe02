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

test('a resisted or stretched grip slows the same object monotonically and remains escapable', () => {
  const free = furnitureGripWalkSpeed(40);
  const glide = furnitureGripWalkSpeed(40, {effort: .3, stretch: .1});
  const staticFriction = furnitureGripWalkSpeed(40, {effort: .8, stretch: .35});
  const pinned = furnitureGripWalkSpeed(40, {effort: 1, stretch: 1});
  assert.ok(free > glide && glide > staticFriction && staticFriction > pinned && pinned > .1);
  assert.equal(furnitureGripWalkSpeed(40, {effort: 7, stretch: 2}), pinned);
  assert.equal(furnitureGripWalkSpeed(40, {effort: NaN, stretch: -1}), free);
});
