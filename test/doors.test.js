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
