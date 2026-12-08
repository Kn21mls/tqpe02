import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3} from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {DoorSwings, installDoors} from '../doors.js';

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
