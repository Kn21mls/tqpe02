import assert from 'node:assert/strict';
import test from 'node:test';
import {Scene, Vector3} from 'three';
import {cabinetGeometry} from '../hunt-cabinet.js';
import {createHuntPanels} from '../hunt-panels.js';

test('a wall panel touches its wall and stays inside the checked patch; a free one stands on the floor', () => {
  const wall = cabinetGeometry(true), free = cabinetGeometry(false);
  wall.computeBoundingBox(); free.computeBoundingBox();
  // The mount puts the centre 10 cm off a wall proven flat for 25 cm to each side.
  assert.ok(Math.abs(wall.boundingBox.min.z + .10) < .004, String(wall.boundingBox.min.z));
  assert.ok(wall.boundingBox.min.x >= -.25 && wall.boundingBox.max.x <= .25);
  assert.ok(wall.boundingBox.max.z <= .10);
  assert.ok(Math.abs(free.boundingBox.min.y + .92) < .004);
  assert.ok(free.boundingBox.max.y <= .25);
  for (const geometry of [wall, free]) assert.ok(geometry.attributes.position.count < 9000);
});

test('a repaired panel changes its lamp and rooms can use fewer panels', () => {
  const scene = new Scene(), nodes = [0, 1, 2].map(x => ({position: new Vector3(x, 0, 0)}));
  const panels = createHuntPanels(scene, nodes);
  assert.equal(panels.stations[0].box.position.y, .92);
  panels.update([1]);
  assert.notEqual(panels.stations[1].box.material, panels.stations[1].material);
  assert.equal(panels.stations[0].box.material, panels.stations[0].material);
  panels.update([]);
  assert.equal(panels.stations[1].box.material, panels.stations[1].material);
  panels.setCount(2);
  assert.deepEqual(panels.stations.map(({box}) => box.visible), [true, true, false]);
  panels.dispose();
  assert.equal(scene.children.length, 0);
});
