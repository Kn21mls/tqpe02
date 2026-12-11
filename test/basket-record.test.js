import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, Scene} from 'three';
import {createSchoolPhysics, preparePhysics} from '../school-physics.js';
import {createBasketRecord} from '../basket-record.js';

const basketKey = 'nis-basketball-record';
function fakeStorage(values = []) {
  const data = new Map(values);
  let writes = 0;
  return {getItem: key => data.get(key), setItem: (key, value) => { ++writes; data.set(key, value); },
    get writes() { return writes; }};
}

test('a new Free Play round retains the best basketball count independently of the bin', () => {
  const storage = fakeStorage([['nis-bin-record', '14']]);
  const round = createBasketRecord(() => storage);
  assert.equal(round.best, 0);
  round.note(1);
  round.note(2);
  round.note(2);
  assert.equal(storage.writes, 2);
  assert.equal(storage.getItem(basketKey), '2');
  assert.equal(storage.getItem('nis-bin-record'), '14');
  const next = createBasketRecord(() => storage);
  next.note(1);
  assert.equal(next.best, 2);
  assert.equal(storage.writes, 2);
});

test('a stale round does not overwrite another tab’s higher score', () => {
  const storage = fakeStorage();
  const first = createBasketRecord(() => storage);
  const second = createBasketRecord(() => storage);
  first.note(3);
  second.note(2);
  assert.equal(second.best, 3);
  assert.equal(storage.writes, 1);
});

test('a stale tab learns the shared best on its next basket even if its own score is lower', () => {
  const storage = fakeStorage([[basketKey, '2']]);
  const first = createBasketRecord(() => storage);
  const second = createBasketRecord(() => storage);
  first.note(4);
  second.note(1);
  assert.equal(second.best, 4);
  assert.equal(storage.writes, 1);
});

test('invalid scores and private-mode storage errors are harmless', () => {
  const storage = fakeStorage([[basketKey, 'not a score']]);
  const round = createBasketRecord(() => storage);
  for (const score of [NaN, Infinity, -1, 1.5, '8']) round.note(score);
  assert.equal(round.best, 0);
  assert.equal(storage.writes, 0);
  const noStorage = createBasketRecord(() => { throw Error('storage disabled'); });
  noStorage.note(2);
  assert.equal(noStorage.best, 2);
});

test('a real Rapier hoop score becomes the personal best in the next session', async () => {
  await preparePhysics();
  const storage = fakeStorage();
  const record = createBasketRecord(() => storage);
  const scene = new Scene(), camera = new PerspectiveCamera(), ray = new Raycaster();
  const floor = new Mesh(new BoxGeometry(20, .2, 20), new MeshBasicMaterial());
  floor.position.y = -.1;
  scene.add(floor);
  scene.updateMatrixWorld(true);
  camera.position.set(0, 1.62, 0);
  camera.lookAt(0, .12, -1);
  camera.updateMatrixWorld(true);
  const meshes = [floor], scores = [];
  const sandbox = createSchoolPhysics({
    scene, meshes, doors: new Map(), camera,
    hit(position, direction, distance) {
      ray.set(position, direction); ray.far = distance;
      return ray.intersectObjects(meshes, false)[0];
    },
    onBasket(score) { scores.push(score); record.note(score); },
  });
  const step = count => {
    for (let i = 0; i < count; i++) sandbox.update(1 / 60, 1.62);
  };
  try {
    step(30);
    const rim = scene.children.find(node => node.geometry?.type === 'TorusGeometry');
    assert.ok(rim, 'the practice hoop is generated on clear floor');
    assert.equal(sandbox.grab(true), true);
    step(30);
    camera.position.copy(rim.position).y += 2.2;
    camera.lookAt(rim.position.x, rim.position.y - 1, rim.position.z);
    camera.updateMatrixWorld(true);
    step(180);
    sandbox.drop();
    step(180);
    assert.deepEqual(scores, [1], 'the same ball fell through the rim once');
    assert.equal(createBasketRecord(() => storage).best, 1);
  } finally {
    sandbox.dispose();
    floor.geometry.dispose();
    floor.material.dispose();
  }
});
