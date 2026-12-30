import assert from 'node:assert/strict';
import test from 'node:test';
import {BoxGeometry, BufferAttribute, Group, InstancedMesh, InterleavedBuffer, InterleavedBufferAttribute, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene} from 'three';
import {createSchoolBatches} from '../school-batches.js';

function school() {
  const model = new Group(), scene = new Scene(), doors = new Map();
  const wall = new MeshStandardMaterial({name: 'wall_int'}), pane = new MeshStandardMaterial({name: 'glass', transparent: true});
  const put = (name, material, x, z) => {
    const geometry = new BoxGeometry(1, 1, 1).translate(x, 1, z), mesh = new Mesh(geometry, material), {normal} = geometry.attributes;
    // As they come from the file: whole numbers, four bytes apart.
    const bytes = new Int8Array(normal.count * 4);
    for (let i = 0; i < normal.count; i++) bytes.set([normal.getX(i) * 127, normal.getY(i) * 127, normal.getZ(i) * 127, z], i * 4);
    geometry.setAttribute('normal', new InterleavedBufferAttribute(new InterleavedBuffer(bytes, 4), 3, 0, true));
    mesh.name = name;
    model.add(mesh);
    return mesh;
  };
  const parts = {near: put('near', wall, 0, -3), far: put('far', wall, 0, -9), behind: put('behind', wall, 0, 6), glass: put('glass', pane, 0, -5), glass2: put('glass2', pane, 1, -5),
    door: put('door', wall, 2, -4), lone: put('lone', new MeshStandardMaterial({name: 'floor'}), 0, -4)};
  parts.chairs = new InstancedMesh(new BoxGeometry(), wall, 2);
  model.add(parts.chairs);
  doors.set(parts.door, new Group());
  scene.add(model);
  scene.updateMatrixWorld(true);
  const meshes = Object.values(parts), batches = createSchoolBatches(meshes, doors);
  const detach = batches.attach(scene, model);
  const camera = new PerspectiveCamera(70, 1.6, .1, 100);
  camera.position.set(0, 1, 0);
  camera.updateMatrixWorld();
  return {model, scene, parts, meshes, batches, camera, detach};
}
// What the graphics card is asked for between the two scene hooks.
function draw({scene, camera, batches}, {multi = true} = {}) {
  const calls = [], extension = {multiDrawElementsWEBGL: (mode, counts, c, type, starts, s, amount) => calls.push(Array.from({length: amount}, (_, i) => [starts[i], counts[i]]))};
  const gl = {getExtension: () => multi ? extension : null, drawElements: (mode, count, type, offset) => calls.push([[offset, count]])};
  const renderer = {getContext: () => gl}, seen = [];
  scene.onBeforeRender(renderer, scene, camera, null);
  scene.traverseVisible(mesh => { if (mesh.isMesh) seen.push(mesh); });
  for (const mesh of seen) {
    mesh.onBeforeRender(renderer);
    const {start, count} = mesh.geometry.drawRange;
    if (mesh.name === 'batch') gl.drawElements(4, count, 5123, start * 2);
    mesh.onAfterRender(renderer);
  }
  scene.onAfterRender(renderer, scene, camera);
  return {calls, seen, stats: batches.stats};
}

test('pieces of one surface are drawn by one call, only those in view, the nearest first', () => {
  const s = school(), {parts, meshes, batches} = s;
  assert.equal(batches.meshes.length, 1, 'walls only: glass needs its own order, doors move, a single floor gains nothing');
  const {position, normal} = batches.meshes[0].geometry.attributes;
  assert.deepEqual([position.count, normal.count, normal.getY(0), normal.data.array[normal.count * 4 - 1]], [72, 72, 0, 6]);
  const {calls, seen, stats} = draw(s);
  assert.deepEqual(calls, [[[0, 72]]], 'near and far lie next to each other in the buffer');
  assert.ok(!seen.includes(parts.near) && !seen.includes(parts.far) && seen.includes(parts.door) && seen.includes(parts.chairs) && seen.includes(parts.glass) && seen.includes(parts.lone));
  assert.deepEqual([stats.drawn, stats.calls], [2, 1]);
  assert.ok(meshes.every(mesh => mesh.visible) && batches.meshes.every(mesh => !mesh.visible), 'nothing is left hidden after the picture');
});

test('a hidden piece stays out, with and without the extension', () => {
  const s = school(), {parts, camera} = s;
  camera.position.z = 20;
  camera.updateMatrixWorld();
  parts.near.visible = false;
  assert.deepEqual(draw(s).calls, [[[144, 36], [72, 36]]]);
  assert.deepEqual(draw(s, {multi: false}).calls, [[[144, 36]], [[72, 36]]]);
  assert.equal(parts.near.visible, false);
});

test('a piece that changed is drawn by itself until it is as before', () => {
  const s = school(), {parts} = s, {geometry} = parts.near, all = draw(s).calls;
  parts.near.geometry = geometry.clone();
  const {seen, calls} = draw(s);
  assert.ok(seen.includes(parts.near));
  assert.deepEqual(calls, [[[72, 36]]]);
  parts.near.geometry = geometry;
  const later = draw(s);
  assert.ok(!later.seen.includes(parts.near));
  assert.deepEqual(later.calls, all);
});

test('surfaces take turns, the one that comes nearest first', () => {
  const s = school(), {scene, model, camera} = s, box = (z, material) => { const mesh = new Mesh(new BoxGeometry(1, 1, 1).translate(0, 1, z), material); model.add(mesh); return mesh; };
  const desk = new MeshStandardMaterial({name: 'desk'}), shelf = new MeshStandardMaterial({name: 'shelf'});
  const meshes = [box(-7, desk), box(-8, desk), box(-2, shelf), box(-12, shelf)];
  s.detach();
  scene.updateMatrixWorld(true);
  const batches = createSchoolBatches(meshes, new Map());
  batches.attach(scene, model);
  const order = () => { draw({scene, camera, batches}); return batches.meshes.toSorted((a, b) => a.renderOrder - b.renderOrder).map(({material}) => material.name); };
  assert.deepEqual(order(), ['shelf', 'desk']);
  camera.position.z = -9;
  camera.rotation.y = Math.PI;
  camera.updateMatrixWorld();
  assert.deepEqual(order(), ['desk', 'shelf']);
  assert.ok(batches.meshes.every(({renderOrder}) => renderOrder >= -1 && renderOrder < 0), 'before the doors and the furniture that stand by themselves');
});

test('other scenes and the way back', () => {
  const s = school(), {scene, model, parts, detach} = s;
  scene.remove(model);
  assert.deepEqual(draw(s).calls, []);
  scene.add(model);
  detach();
  const {seen} = draw(s);
  assert.ok(seen.includes(parts.near) && seen.includes(parts.far));
});

test('after the graphics card was reset the calls go to the new extension', () => {
  const s = school(), {scene, camera, batches, parts} = s, canvas = new EventTarget(), asked = [];
  // Two pieces with a gap between them need the extension.
  parts.near.visible = false;
  const lend = number => ({multiDrawElementsWEBGL: () => asked.push(number)});
  let lent = lend(1);
  const gl = {canvas, getExtension: () => lent, drawElements: () => asked.push('one by one')}, renderer = {getContext: () => gl};
  const [batch] = batches.meshes, entryOf = () => {
    scene.onBeforeRender(renderer, scene, camera, null);
    batch.onBeforeRender(renderer);
    gl.drawElements(4, 36, 5123, 0);
    batch.onAfterRender(renderer);
    scene.onAfterRender(renderer, scene, camera);
  };
  entryOf();
  assert.deepEqual(asked, ['one by one'], 'a single range needs no extension');
  asked.length = 0;
  parts.near.visible = true;
  parts.near.position.x = .5;                              // moved: drawn on its own, far and behind stay
  parts.near.updateMatrixWorld();
  camera.position.z = 20;
  camera.updateMatrixWorld();
  entryOf();
  lent = lend(2);
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  entryOf();
  assert.deepEqual(asked, [1, 2]);
});

test('the numbers of a school are kept once: a piece reads them from its batch, the rest lets go of the file', () => {
  const file = new Float32Array(4000), wall = new MeshStandardMaterial({name: 'wall_int'}), meshes = [];
  // As the loader leaves it: every mesh looks into one large buffer.
  for (const [i, material] of [wall, wall, new MeshStandardMaterial({name: 'floor'})].entries()) {
    const geometry = new BoxGeometry(1, 1, 1).translate(i * 2, 0, 0), {array, count} = geometry.attributes.position;
    file.set(array, i * 300);
    geometry.setAttribute('position', new BufferAttribute(file.subarray(i * 300, i * 300 + count * 3), 3));
    meshes.push(new Mesh(geometry, material));
  }
  const before = meshes.map(({geometry}) => Array.from(geometry.attributes.position.array)), {meshes: [batch]} = createSchoolBatches(meshes, new Map());
  assert.deepEqual(meshes.map(({geometry}) => Array.from(geometry.attributes.position.array)), before, 'the same numbers');
  const buffers = meshes.map(({geometry}) => geometry.attributes.position.array.buffer);
  assert.ok(buffers[0] === batch.geometry.attributes.position.array.buffer && buffers[1] === buffers[0]);
  assert.equal(buffers[2].byteLength, 24 * 3 * 4, 'only its own part');
  assert.equal(meshes[1].geometry.attributes.position.getX(0), before[1][0]);
});
