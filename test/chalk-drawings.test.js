import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene, Vector3} from 'three';
import {createChalkStorage, indexChalkBoards, maxChalkStrokes} from '../chalk-drawings.js';
import {createSchoolPhysics, preparePhysics} from '../school-physics.js';

const oldMap = 'a'.repeat(64);
const newMap = 'b'.repeat(64);
function memory() {
  return {value: null, reads: 0, writes: 0,
    getItem() { this.reads++; return this.value; },
    setItem(_key, value) { this.writes++; this.value = value; }};
}
function board(x, z = -1.5) {
  const material = new MeshBasicMaterial();
  material.name = 'chalkboard';
  const mesh = new Mesh(new BoxGeometry(1.5, 1.3, .05), material);
  mesh.position.set(x, 1.5, z);
  mesh.updateMatrixWorld(true);
  return mesh;
}

test('identical materials on different board positions keep separate strokes; update isolates versions', () => {
  const store = memory();
  const first = board(0), second = board(3);
  const {boards, signatureOf} = indexChalkBoards([first, second]);
  assert.notEqual(signatureOf.get(first), signatureOf.get(second));
  const drawings = createChalkStorage(oldMap, boards, () => store);
  drawings.save([{board: second, points: [new Vector3(3, 1.5, -1.47)]}], signatureOf);
  const replacedFirst = board(0), replacedSecond = board(3);
  const reloaded = indexChalkBoards([replacedSecond, replacedFirst]).boards;
  assert.deepEqual(createChalkStorage(oldMap, reloaded, () => store).load(), [
    {board: replacedSecond, points: [[3, 1.5, -1.47]]},
  ]);
  assert.deepEqual(createChalkStorage(newMap, reloaded, () => store).load(), []);
  assert.deepEqual(createChalkStorage(oldMap, indexChalkBoards([replacedFirst]).boards, () => store).load(), []);
  assert.equal(indexChalkBoards([board(0), board(0)]).boards.size, 0);
});

test('malformed, out-of-bounds and oversized strokes are rejected; storage failures are harmless', () => {
  const store = memory(), target = board(0);
  const {boards, signatureOf} = indexChalkBoards([target]);
  const drawings = createChalkStorage(oldMap, boards, () => store);
  store.value = '{broken';
  assert.deepEqual(drawings.load(), []);
  const stroke = {board: signatureOf.get(target), points: [[0, 1.5, -1.47]]};
  store.value = JSON.stringify({version: 1, mapVersion: oldMap, strokes: [
    {...stroke, points: [[5, 1.5, -1.47]]},
    {...stroke, points: [[0, 'bad', -1.47]]},
    {...stroke, points: Array.from({length: 97}, () => stroke.points[0])},
    stroke,
  ]});
  assert.equal(drawings.load().length, 1);
  store.value = JSON.stringify({version: 1, mapVersion: oldMap, strokes: Array.from({length: 260}, () => stroke)});
  assert.equal(drawings.load().length, maxChalkStrokes);
  const blocked = createChalkStorage(oldMap, boards, () => { throw Error('disabled'); });
  assert.deepEqual(blocked.load(), []);
  assert.doesNotThrow(() => blocked.save([], signatureOf));
});

test('chalk drawing input saves on completion and restores in another Free Play on the same map only', async () => {
  await preparePhysics();
  const store = memory();
  function open(activities = true, mapVersion = oldMap) {
    const scene = new Scene(), panel = board(0);
    const meshes = [panel], camera = new PerspectiveCamera(), ray = new Raycaster();
    scene.add(panel);
    camera.position.set(0, 1.6, 0);
    camera.updateMatrixWorld(true);
    const sandbox = createSchoolPhysics({scene, meshes, doors: new Map(), camera,
      hit(pos, dir, far) { ray.set(pos, dir); ray.far = far; return ray.intersectObjects(meshes, false)[0]; },
      activities, mapVersion, getChalkStorage: () => store});
    return {sandbox, scene, camera, panel};
  }
  const first = open();
  try {
    assert.equal(first.sandbox.equip('chalk'), true);
    assert.equal(first.sandbox.canDraw(), true);
    assert.equal(first.sandbox.draw(), true);
    first.camera.position.x += .09;
    first.camera.updateMatrixWorld(true);
    assert.equal(first.sandbox.draw(), true);
    assert.equal(store.writes, 0);
    first.sandbox.stopDrawing();
    first.sandbox.stopDrawing();
    assert.equal(store.writes, 1);
  } finally { first.sandbox.dispose(); }
  const next = open(), changed = open(true, newMap), hunt = open(false);
  try {
    const line = next.scene.children.find(o => o.isLine);
    assert.equal(line.geometry.attributes.position.count, 2);
    assert.equal(changed.scene.children.some(o => o.isLine), false);
    assert.equal(hunt.scene.children.some(o => o.isLine), false);
  } finally {
    for (const setup of [next, changed, hunt]) setup.sandbox.dispose();
  }
  assert.equal(store.writes, 1);
});
