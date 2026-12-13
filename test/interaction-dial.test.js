import test from 'node:test';
import assert from 'node:assert/strict';
import {wheelSector, wheelSelection} from '../item-wheel.js';

test('tap sectors agree with locked mouse directions across the eight live slots', () => {
  for (const radius of [112, 135, 189]) {
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      for (const extent of [.54,.7,.94]) {
        const x = Math.sin(angle) * radius * extent, y = -Math.cos(angle) * radius * extent;
        assert.equal(wheelSector(x,y,radius), i);
        assert.equal(wheelSector(x,y,radius), wheelSelection(x,y));
      }
    }
  }
});

test('the hub, exterior and a hidden picker never imply an item selection', () => {
  assert.equal(wheelSector(0,0,160), -1);
  assert.equal(wheelSector(68,0,160), -1);
  assert.equal(wheelSector(-177,0,160), -1);
  assert.equal(wheelSector(1,1,0), -1);
});
