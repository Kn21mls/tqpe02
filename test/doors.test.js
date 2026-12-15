import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, Frustum, Group, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3} from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {DoorSwings, installDoors, roomDoorKeys, syncSchoolDoorAngles} from '../doors.js';
import {readArenaMap} from '../tools/export_arena_collision.js';
import {loadMapScene} from '../tools/check_map_geometry.js';

test('packed stainless handles follow the leaf while a rail using the same material stays put', () => {
  const scene = new Group();
  const oak = new MeshBasicMaterial({name: 'door_oak'});
  const stainless = new MeshBasicMaterial({name: 'stainless'});
  const panel = new Mesh(new BoxGeometry(1, 2.05, 0.04).translate(0, 1.025, 0), oak);
  const handle = new BoxGeometry(0.1, 0.03, 0.07).translate(0.41, 1, 0.03);
  const rail = new BoxGeometry(1.1, 0.04, 0.05).translate(0.4, 1, 1);
  const metals = new Mesh(mergeGeometries([handle, rail]), stainless);
  scene.add(panel, metals);
  const doors = installDoors(scene);
  const [[movingHandle, hinge]] = [...doors].filter(([part]) => part.material === stainless);
  assert.equal(hinge, [...doors].find(([part]) => part.material === oak)[1]);
  assert.equal(metals.geometry.index.count, rail.index.count);
  const handlePosition = () => movingHandle.localToWorld(new Vector3(0.41, 1, 0.03));
  const closed = handlePosition();
  const swings = new DoorSwings();
  swings.toggle(hinge);
  swings.update(0.35, false);
  assert.ok(handlePosition().distanceTo(closed) > 0.7);
  swings.toggle(hinge);
  swings.update(0.35, false);
  assert.ok(handlePosition().distanceTo(closed) < 1e-8);
});

test('the new wing leaf carries a brass handle exported in a different transform', () => {
  const model = new Group();
  const leafMaterial = new MeshBasicMaterial({name: 'kz_door_light'});
  const brass = new MeshBasicMaterial({name: 'f3_brass_handle'});
  const leaf = new Mesh(new BoxGeometry(1, 2.1, .05).translate(0, 1.05, 0), leafMaterial);
  const originalHandle = new Mesh(new BoxGeometry(.13, .06, .07), brass);
  leaf.position.x = 4;
  originalHandle.position.set(4.41, 1.03, .05);
  model.add(leaf, originalHandle);
  const doors = installDoors(model, {extended: true});
  const [[handle, hinge]] = [...doors].filter(([part]) => part.material === brass);
  assert.equal(doors.get([...doors.keys()].find(part => part.material === leafMaterial)), hinge);
  const position = () => handle.getWorldPosition(new Vector3());
  const initial = position();
  assert.ok(initial.distanceTo(originalHandle.position) < 1e-8);
  const swing = new DoorSwings();
  swing.setOpen(hinge, true, true);
  assert.ok(position().distanceTo(initial) > .7);
  swing.setOpen(hinge, false, true);
  assert.ok(position().distanceTo(initial) < 1e-8);
});

test('a swing away from the player stops at an obstruction and reverses without snapping', () => {
  const hinge = new Group();
  const doors = new DoorSwings();
  doors.toggle(hinge, -1);
  doors.update(.22, false);
  const angle = hinge.rotation.y;
  assert.ok(angle < 0 && angle > -Math.PI / 2);
  doors.update(.1, false, () => true);
  assert.equal(hinge.rotation.y, angle);
  doors.toggle(hinge);
  doors.update(.001, false);
  assert.ok(hinge.rotation.y > angle && hinge.rotation.y - angle < .01);
  doors.update(.55, false);
  assert.equal(Math.abs(hinge.rotation.y), 0);
});

test('a packed door culling bound uses exactly indexed vertices and follows the open hinge', () => {
  const scene = new Group();
  const wood = new MeshBasicMaterial({name: 'door_oak'});
  const door = x => new BoxGeometry(1, 2.05, .06).translate(x, 1.025, 0);
  const original = new Mesh(mergeGeometries([door(0), door(30)]), wood);
  scene.add(original);
  const parts = [...installDoors(scene)];
  assert.equal(parts.length, 2);
  const camera = new PerspectiveCamera(60, 1, .05, 80);
  camera.position.set(0, 1, 4);
  camera.lookAt(0, 1, 0);
  camera.updateMatrixWorld(true);
  const frustum = new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const near = parts.find(([part]) => frustum.intersectsObject(part));
  assert.equal(parts.filter(([part]) => frustum.intersectsObject(part)).length, 1);
  assert.ok(near);
  for (const angle of [0, .4, .9, Math.PI / 2]) {
    for (const [part, hinge] of parts) {
      hinge.rotation.y = angle;
      hinge.updateMatrixWorld(true);
      const sphere = part.geometry.boundingSphere.clone().applyMatrix4(part.matrixWorld);
      const {index, attributes} = part.geometry;
      for (let i = 0; i < index.count; i++) {
        const vertex = new Vector3().fromBufferAttribute(attributes.position, index.getX(i)).applyMatrix4(part.matrixWorld);
        assert.ok(vertex.distanceTo(sphere.center) <= sphere.radius + 1e-8);
      }
    }
    assert.ok(frustum.intersectsObject(near[0]));
  }
});

test('door movement emits once per actual swing and not for blocked or snap-only transitions', () => {
  const hinge = new Group(), doors = new DoorSwings();
  const heard = [];
  const report = door => heard.push(door);
  doors.toggle(hinge);
  doors.update(.05, false, () => true, report);
  assert.deepEqual(heard, []);
  doors.toggle(hinge);
  doors.update(0, false, null, report);
  assert.deepEqual(heard, []);
  doors.update(.1, false, null, report);
  doors.update(.1, false, null, report);
  assert.deepEqual(heard, [hinge]);
  doors.toggle(hinge);
  doors.update(.55, false, null, report);
  assert.deepEqual(heard, [hinge, hinge]);
  doors.setOpen(hinge, true, true);
  doors.update(.55, true, null, report);
  assert.deepEqual(heard, [hinge, hinge]);
});

test('movement reports the intended direction even when reversing near the latch or snapping with reduced motion', () => {
  const hinge = new Group(), doors = new DoorSwings(), edges = [];
  const report = (door, open) => edges.push([door, open]);
  doors.toggle(hinge);
  doors.update(.035, false, null, report);
  assert.ok(hinge.rotation.y > 0 && hinge.rotation.y < .2);
  doors.toggle(hinge);
  doors.update(.01, false, null, report);
  doors.update(.55, false, null, report);
  assert.deepEqual(edges, [[hinge, true], [hinge, false]]);
  doors.setOpen(hinge, true, true);
  doors.toggle(hinge);
  doors.update(0, true, null, report);
  assert.deepEqual(edges, [[hinge, true], [hinge, false], [hinge, false]]);
});

test('legacy map follows a reversed school snapshot without snapping or losing an interrupted close', async () => {
  const {bytes} = await readArenaMap(false);
  const keys = roomDoorKeys(installDoors(await loadMapScene(bytes), {extended:true}));
  const [id,hinge] = [...keys].find(([,leaf]) => !leaf.userData.roomDoor);
  const swings = new DoorSwings();
  let previous;
  const commit = side => {
    previous = syncSchoolDoorAngles(keys, swings, previous, side ? [[id,side]] : []);
  };
  commit(1);
  commit(-1);
  assert.equal(hinge.rotation.y,Math.PI/2);
  swings.update(.55,false);
  assert.ok(Math.abs(hinge.rotation.y)<1e-6,'the leaf crosses zero midway');
  swings.update(.55,false);
  assert.equal(hinge.rotation.y,-Math.PI/2);
  commit(0);
  swings.update(.15,false);
  assert.ok(hinge.rotation.y<0);
  const before = hinge.rotation.y;
  commit(1);
  assert.equal(hinge.rotation.y,before);
  swings.update(1.2,false);
  assert.equal(hinge.rotation.y,Math.PI/2);
  commit(-1);
  swings.update(.01,true);
  assert.equal(hinge.rotation.y,-Math.PI/2);
});
