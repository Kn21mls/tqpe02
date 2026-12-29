import assert from 'node:assert/strict';
import test from 'node:test';
import {Scene, Vector3} from 'three';
import {cabinetGeometry, cabinetRoom, stepAroundCabinets} from '../hunt-cabinet.js';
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

test('a player stops in front of a wall panel, walks around it along the wall and can always leave', () => {
  const panel = {mounted: true, box: {visible: true, position: new Vector3(0, 4.9, .1)}}, eye = 5.22;
  const walk = (x, z, dx, dz, steps, stations = [panel]) => {
    const at = {x, y: eye, z}, away = () => Math.hypot(at.x, at.z - .1);
    let nearest = away();
    for (let i = 0; i < steps; i++) {
      const step = stepAroundCabinets(stations, at, {x: dx, z: dz});
      assert.ok(Math.hypot(step.x, step.z) < Math.hypot(dx, dz) * 6 + 1e-9, 'no jump');
      at.x += step.x; at.z = Math.max(.25, at.z + step.z); // The wall itself.
      nearest = Math.min(nearest, away());
    }
    return {at, nearest};
  };
  const front = walk(0, 2, 0, -.05, 80);
  assert.ok(Math.abs(front.nearest - cabinetRoom) < 1e-6);
  const along = walk(-1.5, .27, .05, 0, 80);
  assert.ok(along.at.x > 1, 'got past: ' + along.at.x);
  assert.ok(along.nearest > cabinetRoom - .02, String(along.nearest));
  const inside = walk(0, .3, 0, .05, 20);
  assert.ok(inside.at.z > 1.2);
  assert.ok(walk(0, 2, 0, -.05, 80, [{...panel, mounted: false}]).at.z < .26, 'a free panel is left as it was');
  assert.ok(walk(0, 2, 0, -.05, 80, [{...panel, box: {...panel.box, position: new Vector3(0, .9, .1)}}]).at.z < .26, 'another floor');
});
