import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3} from 'three';
import {installDoors, splitParts} from '../doors.js';
import {loadMapScene} from '../tools/check_map_geometry.js';
import {readV107MapSource} from '../tools/build-v107-map.mjs';

const piece = (name, size, at) => {
  const mesh = new Mesh(new BoxGeometry(...size), new MeshBasicMaterial({name}));
  mesh.position.set(...at);
  return mesh;
};

test('a new leaf takes its edge strip, lever and closer along, and stays one door', () => {
  const model = new Group();
  model.add(
    piece('door_107 · Дуб', [.9, 2, .04], [0, 1, 0]),
    piece('door_107 · Кромка', [.9, 2, .042], [0, 1, 0]),
    piece('door_fit_107 · 22 металл', [.12, .02, .05], [.38, 1, .05]),
    piece('door_fit_107 · 42', [.3, .06, .05], [-.2, 1.9, .05]),
    piece('wall_107 · Стена', [.9, 2, .04], [0, 1, 3]));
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
    piece('door_107 · Дуб', [.9, 2, .04], [0, 1, 0]),
    piece(bead, [.14, .9, .05], [.2, 1.3, 0]),
    piece('glass', [.1, .86, .01], [.2, 1.3, 0]),
    piece(bead, [.02, 2, .06], [.46, 1, 0]),
    piece('glass', [.4, .4, .01], [0, 1.3, .6]));
  const doors = installDoors(model, {extended: true, room305: true}), [hinge] = new Set(doors.values());
  assert.equal(hinge.children.filter(mesh => mesh.isMesh).length, 3);
});

test('a door drawn on a wall stays shut', () => {
  const model = new Group();
  model.add(piece('door_107 · Дуб', [.9, 2, .04], [0, 1, 0]), piece('door_107 · Дуб', [.9, 2, .04], [4, 1, 0]));
  assert.equal(new Set(installDoors(model, {extended: true, room305: true, shut: [[4, 1, 0]]}).values()).size, 1);
});

test('every door drawn into the v107 school opens as a whole, except those with a wall behind', async () => {
  const data = new URL('../dist/room-305/', import.meta.url);
  const {geometry, shutDoors} = JSON.parse(await readFile(new URL('school-v107.json', data)));
  const scene = await loadMapScene(await readV107MapSource(geometry));
  const doors = installDoors(scene, {extended: true, room305: true, shut: shutDoors}), fresh = new Set();
  for (const [mesh, hinge] of doors) if (mesh.material.name.startsWith('door_107 · ')) fresh.add(hinge);
  assert.equal(shutDoors.length, 12);
  assert.ok(fresh.size >= 30, fresh.size + ' new doors');
  const left = [], box = new Box3();
  scene.traverse(mesh => {
    if (!mesh.isMesh || !mesh.material.name.startsWith('door_107 · ') || doors.has(mesh)) return;
    for (const part of splitParts(mesh)) {
      const middle = box.copy(part.bounds).applyMatrix4(mesh.matrixWorld).getCenter(new Vector3());
      if (!shutDoors.some(at => middle.distanceTo(new Vector3(...at)) < 1.2)) left.push(middle.toArray().map(value => +value.toFixed(1)).join());
    }
  });
  assert.deepEqual(left, []);
});
