import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3} from 'three';
import {DoorSwings, installDoors, roomDoorKeys} from '../doors.js';
import {narrowPassage, roomDoorTouches} from '../room-door-fit.js';
import {loadMapCollision} from '../tools/check_map_geometry.js';

const options = {extended:true, room305:true};
function diagonalDoor(width = .9) {
  const scene = new Group();
  const geometry = new BoxGeometry(width, 2.05, .04).translate(width / 2, 1.025, 0).rotateY(-Math.PI / 4);
  scene.add(new Mesh(geometry, new MeshBasicMaterial({name:'door_oak'})));
  return [...installDoors(scene, options).values()][0];
}

test('diagonal leaf has slim local bounds; motion away from existing contact is allowed', () => {
  const hinge = diagonalDoor();
  assert.ok(Math.abs(hinge.userData.leafBounds.max.z - .02) < .001);
  const eye = hinge.localToWorld(new Vector3(.53, 1.62, .285));
  hinge.rotation.y = .02;
  assert.equal(roomDoorTouches(hinge, eye, 1.62, .3, 0), false);
  hinge.rotation.y = -.02;
  assert.equal(roomDoorTouches(hinge, eye, 1.62, .3, 0), true);
  assert.equal(roomDoorTouches(hinge, eye.clone().setY(5.2), 1.62, .3, 0), false);
});

test('closing backs off before crossing a player, even in a single frame and from either side', () => {
  for (const side of [-1,1]) for (const reduced of [false, true]) {
    const hinge = diagonalDoor(), swings = new DoorSwings();
    const player = hinge.parent.localToWorld(new Vector3(.53, 1.62, -.53 * side));
    const obstructed = (h, last) => roomDoorTouches(h, player, 1.62, .3, last);
    swings.setOpen(hinge, true, true, side);
    swings.toggle(hinge);
    let notices = 0;
    for (let frame = 0; frame < 90; frame++) {
      swings.update(1/60, reduced, obstructed, null, () => notices++);
      assert.ok(hinge.rotation.y * side > Math.PI / 4);
    }
    assert.equal(notices, 1);
    assert.equal(hinge.rotation.y, side * Math.PI / 2);
    swings.toggle(hinge);
    swings.update(.6, false);
    assert.equal(Math.abs(hinge.rotation.y), 0);
  }
});

test('narrow clearance applies at an open passage, never against a closed leaf or on other floors', () => {
  const hinge = diagonalDoor(.55), swings = new DoorSwings();
  const point = hinge.localToWorld(new Vector3(.275, 1.62, .3));
  assert.equal(narrowPassage([hinge], point), false);
  swings.setOpen(hinge, true, true);
  assert.equal(narrowPassage([hinge], point), true);
  assert.equal(narrowPassage([hinge], point.setY(5.3)), false);
});

test('real RC07: jambs stay static, three cracks open wider, Room 305 glass and handle follow the door', async () => {
  const bytes = Buffer.concat([0,1].map(i => readFileSync(
    new URL('../preview-assets/room-305/school.glb.part' + i, import.meta.url))));
  const {hit, doors} = await loadMapCollision(bytes, options);
  const keys = roomDoorKeys(doors), swings = new DoorSwings();
  assert.equal(keys.size, 89);
  for (const key of ['1414:361:1897','3327:766:3798']) {
    const hinge = keys.get(key);
    const spindle = hinge.children.find(mesh => mesh.name === 'Lever spindle');
    assert.ok(spindle && doors.get(spindle) === hinge);
    assert.ok(spindle.scale.z > hinge.userData.leafBounds.max.z * 2);
  }
  assert.equal(new Set(doors.values()).size, keys.size);
  const ajar = [...keys.values()].filter(h => h.rotation.y !== 0);
  assert.equal(ajar.length, 3);
  for (const h of keys.values()) {
    const size = h.userData.leafBounds.getSize(new Vector3());
    assert.ok(size.z < .075 && size.x >= .5 && size.y > 1.95);
    assert.equal(swings.isOpen(h), false);
    assert.ok(Math.abs(h.rotation.y) < .15);
  }
  for (const h of ajar) {
    const side = -Math.sign(h.rotation.y);
    swings.toggle(h, side);
    swings.update(.7, false);
    assert.equal(h.rotation.y, side * Math.PI / 2);
    swings.toggle(h);
    swings.update(.7, false);
    assert.equal(Math.abs(h.rotation.y), 0);
  }
  // Off-centre shoulder/eye rays used to snag these eight panes even
  // though centreline walkthroughs passed. The wall windows stay static.
  const inserts = [...doors].filter(([mesh]) => mesh.material.name === 'glass');
  assert.equal(inserts.length, 8);
  for (const [,hinge] of inserts) {
    swings.setOpen(hinge, true, true);
    for (const side of [-1, 1]) {
      const origin = hinge.parent.localToWorld(new Vector3(.19, 1.62, side * .12));
      const direction = new Vector3(0,0,-side).transformDirection(hinge.parent.matrixWorld);
      assert.equal(Boolean(hit(origin, direction, .24)), false);
    }
    swings.setOpen(hinge, false, true);
  }
  // Include the pair with detached oak faces and the previously wide-open
  // north doors. Probe from both directions, at ankle, waist and eye level.
  for (const key of ['3757:766:4309','5851:1:3604','5804:1:3651','4676:1:8410','4676:361:8410']) {
    const hinge = keys.get(key);
    assert.ok(hinge, key);
    if (key === '3757:766:4309') {
      assert.ok(hinge.children.some(mesh => mesh.material.name === 'door_glass_insert'));
      assert.ok(hinge.children.some(mesh => mesh.material.name === 'stainless'));
    }
    for (const side of [-1,1]) for (const height of [.1,.91,1.62]) {
      const origin = hinge.parent.localToWorld(new Vector3(hinge.userData.leafBounds.max.x / 2, height, side * .35));
      const direction = new Vector3(0,0,-side).transformDirection(hinge.parent.matrixWorld);
      const ray = () => hit(origin, direction, .7);
      assert.equal(doors.get(ray()?.object) === hinge, true, key + ' not closed');
      swings.setOpen(hinge, true, true, side);
      assert.equal(Boolean(ray()), false, key + ' blocked');
      swings.setOpen(hinge, false, true);
    }
  }
});
