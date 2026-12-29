import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3} from 'three';
import {installDoors} from '../doors.js';
import {loadMapScene} from '../tools/check_map_geometry.js';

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

test('every door drawn into the v107 school opens as a whole', async () => {
  const data = new URL('../dist/room-305/', import.meta.url);
  const {geometry} = JSON.parse(await readFile(new URL('school-v107.json', data)));
  const scene = await loadMapScene(await readFile(new URL(geometry.url, data)));
  const doors = installDoors(scene, {extended: true, room305: true}), fresh = new Set();
  for (const [mesh, hinge] of doors) if (mesh.material.name.startsWith('door_107 · ')) fresh.add(hinge);
  assert.ok(fresh.size >= 40, fresh.size + ' new doors');
  const left = [];
  scene.traverse(mesh => {
    if (mesh.isMesh && mesh.material.name.startsWith('door_107 · ') && !doors.has(mesh) && mesh.geometry.index.count) left.push(mesh.material.name);
  });
  assert.deepEqual(left, []);
});
