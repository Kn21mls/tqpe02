import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3} from 'three';
import {installDoors, splitParts} from '../doors.js';
import {loadMapScene} from '../tools/check_map_geometry.js';
import {readV108MapSource} from '../tools/build-v108-map.mjs';

const piece = (name, size, at) => {
  const mesh = new Mesh(new BoxGeometry(...size), new MeshBasicMaterial({name}));
  mesh.position.set(...at);
  return mesh;
};

test('a new leaf takes its edge strip, lever and closer along, and stays one door', () => {
  const model = new Group();
  model.add(
    piece('door_108 · Дуб', [.9, 2, .04], [0, 1, 0]),
    piece('door_108 · Кромка', [.9, 2, .042], [0, 1, 0]),
    piece('door_fit_108 · 22 металл', [.12, .02, .05], [.38, 1, .05]),
    piece('door_fit_108 · 42', [.3, .06, .05], [-.2, 1.9, .05]),
    piece('wall_108 · Стена', [.9, 2, .04], [0, 1, 3]));
  const doors = installDoors(model, {extended: true, room305: true}), hinges = new Set(doors.values());
  assert.equal(hinges.size, 1);
  const [hinge] = hinges;
  assert.equal(hinge.children.filter(mesh => mesh.isMesh).length, 4);
  // The hinge stands on the side away from the lever.
  assert.ok(hinge.getWorldPosition(new Vector3()).x < -.4);
});

test('the window of a new leaf swings with it, and the frame around the leaf stays', () => {
  const model = new Group(), bead = 'V104 • Дуб холл рама';
  model.add(
    piece('door_108 · Дуб', [.9, 2, .04], [0, 1, 0]),
    piece(bead, [.14, .9, .05], [.2, 1.3, 0]),
    piece('glass', [.1, .86, .01], [.2, 1.3, 0]),
    piece(bead, [.02, 2, .06], [.46, 1, 0]),
    piece('glass', [.4, .4, .01], [0, 1.3, .6]));
  const doors = installDoors(model, {extended: true, room305: true}), [hinge] = new Set(doors.values());
  assert.equal(hinge.children.filter(mesh => mesh.isMesh).length, 3);
});

test('a door drawn on a wall stays shut', () => {
  const model = new Group();
  model.add(piece('door_108 · Дуб', [.9, 2, .04], [0, 1, 0]), piece('door_108 · Дуб', [.9, 2, .04], [4, 1, 0]));
  assert.equal(new Set(installDoors(model, {extended: true, room305: true, shut: [[4, 1, 0]]}).values()).size, 1);
});

test('every door drawn into the v108 school opens as a whole, except those with a wall behind', async () => {
  const data = new URL('../dist/room-305/', import.meta.url);
  const {geometry, shutDoors} = JSON.parse(await readFile(new URL('school-v108.json', data)));
  const scene = await loadMapScene(await readV108MapSource(geometry));
  const doors = installDoors(scene, {extended: true, room305: true, shut: shutDoors}), fresh = new Set();
  for (const [mesh, hinge] of doors) if (mesh.material.name.startsWith('door_108 · ')) fresh.add(hinge);
  assert.equal(shutDoors.length, 15);
  assert.ok(fresh.size >= 30, fresh.size + ' new doors');
  const left = [], box = new Box3();
  scene.traverse(mesh => {
    if (!mesh.isMesh || !mesh.material.name.startsWith('door_108 · ') || doors.has(mesh)) return;
    for (const part of splitParts(mesh)) {
      const middle = box.copy(part.bounds).applyMatrix4(mesh.matrixWorld).getCenter(new Vector3());
      if (!shutDoors.some(at => middle.distanceTo(new Vector3(...at)) < 1.2)) left.push(middle.toArray().map(value => +value.toFixed(1)).join());
    }
  });
  assert.deepEqual(left, []);
});

test('both leaves of the main entrance and of an inner double door open, each around its outer edge', async () => {
  const data = new URL('../dist/room-305/', import.meta.url);
  const {geometry, shutDoors} = JSON.parse(await readFile(new URL('school-v108.json', data)));
  const scene = await loadMapScene(await readV108MapSource(geometry)), middle = new Vector3(), turn = new Vector3();
  const leaves = [...new Set(installDoors(scene, {extended: true, room305: true, shut: shutDoors}).values())].map(hinge => ({
    at: hinge.userData.leafBounds.getCenter(middle).applyMatrix4(hinge.matrixWorld).toArray(), hinge: hinge.getWorldPosition(turn).toArray()}));
  for (const pair of [
    [[66.46, 1.16, 52.18], [67.23, 1.16, 52.18]], [[78.44, 1.16, 52.18], [79.22, 1.16, 52.18]], [[97, 5.38, 77.17], [97, 5.38, 77.74]],
  ]) {
    const [left, right] = pair.map(at => leaves.find(leaf => Math.hypot(...leaf.at.map((value, i) => value - at[i])) < .25));
    assert.ok(left && right, 'two leaves at ' + pair[0]);
    const apart = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
    assert.ok(apart(left.hinge, right.hinge) > apart(left.at, right.at) + .4, 'hinges on the outside at ' + pair[0]);
  }
});
