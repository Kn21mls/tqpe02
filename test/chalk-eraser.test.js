import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene, Vector3} from 'three';
import {nearestChalkStroke} from '../chalk-eraser.js';
import {createSchoolPhysics, preparePhysics} from '../school-physics.js';

test('eraser projects to the nearest line segment but does not cross boards or erase distant marks', () => {
  const board = {}, other = {};
  const point = new Vector3(0, 0, 0);
  const strokes = [
    {board: other, points: [point.clone()]},
    {board, points: [new Vector3(-.3, .04, 0), new Vector3(.3, .04, 0)]},
    {board, points: [new Vector3(0, .06, 0)]},
  ];
  assert.equal(nearestChalkStroke(strokes, board, point), 1);
  assert.equal(nearestChalkStroke(strokes, other, point), 0);
  assert.equal(nearestChalkStroke(strokes, board, new Vector3(0, -.08, 0)), -1);
});

test('Free Play contextual eraser deletes one targeted mark and frees its geometry', async () => {
  await preparePhysics();
  const scene = new Scene(), camera = new PerspectiveCamera(), ray = new Raycaster();
  const material = new MeshBasicMaterial();material.name = 'chalkboard';
  const boardA = new Mesh(new BoxGeometry(1.2, 1, .05), material);
  const boardB = new Mesh(new BoxGeometry(1.2, 1, .05), material);
  boardA.position.set(0, 1.62, -1.2);
  boardB.position.set(2, 1.62, -1.2);
  scene.add(boardA, boardB, camera);
  scene.updateMatrixWorld(true);
  const aim = (x, markX = x) => {
    camera.position.set(x, 1.62, 0);
    camera.lookAt(new Vector3(markX, 1.62, -1.2));
    camera.updateMatrixWorld(true);
  };
  const meshes = [boardA, boardB];
  let time = 1000;
  const hit = (from, direction, far) => {
    ray.set(from, direction);ray.far = far;
    return ray.intersectObjects(meshes, false)[0];
  };
  const memory = new Map();
  const storage = {getItem: key => memory.get(key), setItem: (key, value) => memory.set(key, value)};
  const options = {scene, meshes, doors: new Map(), camera, hit, clock: () => time, mapVersion: 'a'.repeat(64), getChalkStorage: () => storage};
  let game = createSchoolPhysics(options);
  const lines = () => scene.children.filter(node => node.isLine);
  try {
    aim(0);
    assert.ok(game.equip('chalk'));
    assert.equal(game.canDraw(), true);
    assert.equal(game.draw(), true);
    game.stopDrawing();
    aim(0, .3);
    assert.equal(game.draw(), true);
    game.stopDrawing();
    aim(2);
    assert.equal(game.draw(), true);
    game.stopDrawing();
    assert.equal(lines().length, 3);
    let disposed = false;
    lines()[0].geometry.addEventListener('dispose', () => { disposed = true; });
    aim(0);
    assert.ok(game.equip('eraser'));
    assert.equal(game.canErase(), true);
    assert.equal(game.erase(), true);
    assert.equal(disposed, true);
    assert.equal(lines().length, 2);
    time += 90;
    assert.equal(game.erase(), false);
    aim(0, 1);
    assert.equal(game.canErase(), false);
    assert.equal(game.erase(), false);
    aim(2);
    time += 90;
    assert.equal(game.erase(), true);
    assert.equal(lines().length, 1);
    game.stopDrawing();
    const stored = JSON.parse(memory.get('nis-chalk-drawings-v1'));
    assert.equal(stored.strokes.length, 1);
    game.dispose();
    game = createSchoolPhysics(options);
    assert.equal(lines().length, 1);
    assert.ok(Math.abs(lines()[0].geometry.attributes.position.getX(0) - .3) < .01);
  } finally {
    game.dispose();
    boardA.geometry.dispose();boardB.geometry.dispose();material.dispose();
  }
});
