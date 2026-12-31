import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {BoxGeometry, Vector3} from 'three';
import {drawnLeaves, readSchool} from '../tools/cull-map.mjs';
import {cells, rooms, treeOf} from '../tools/cull-grid.mjs';
import {choosePlaces} from '../tools/cull-look.mjs';
import {writeSchool} from '../tools/cull-write.mjs';
import {finePositions} from '../tools/fine-positions.mjs';
import {liftLayers} from '../tools/lift-layers.mjs';
import {readAccessor, readGlb, writeGlb} from '../tools/raw-glb.mjs';

// A raw school of boxes: {name, size, at: [[x, y, z], …], cuts}
function school(things, look = {}) {
  const gltf = {asset: {version: '2.0'}, scene: 0, scenes: [{nodes: []}], nodes: [], meshes: [], materials: [], images: [], textures: [], accessors: [], bufferViews: [], buffers: [{byteLength: 0}]}, chunks = [];
  let bytes = 0;
  const accessor = (array, type, componentType, count, extra) => {
    gltf.bufferViews.push({buffer: 0, byteOffset: bytes, byteLength: array.byteLength});
    chunks.push(array);
    bytes += Math.ceil(array.byteLength / 4) * 4;
    return gltf.accessors.push({bufferView: gltf.bufferViews.length - 1, type, componentType, count, ...extra}) - 1;
  };
  for (const {name, size, at, cuts = 1, paints = []} of things) {
    const {attributes: {position, normal}, index} = new BoxGeometry(...size, cuts, cuts, cuts);
    const attributes = {POSITION: accessor(position.array, 'VEC3', 5126, position.count, {min: size.map(v => -v / 2), max: size.map(v => v / 2)}), NORMAL: accessor(normal.array, 'VEC3', 5126, normal.count)};
    paints.forEach((paint, set) => { attributes['COLOR_' + set] = accessor(new Float32Array(position.count * 4).map((_, i) => [...paint, 1][i % 4]), 'VEC4', 5126, position.count); });
    const material = gltf.materials.push({name, doubleSided: true, pbrMetallicRoughness: {roughnessFactor: .5}, ...look[name]}) - 1;
    const mesh = gltf.meshes.push({primitives: [{attributes, indices: accessor(Uint32Array.from(index.array), 'SCALAR', 5125, index.count), material, mode: 4}]}) - 1;
    for (const translation of at) gltf.scenes[0].nodes.push(gltf.nodes.push({mesh, translation}) - 1);
  }
  gltf.buffers[0].byteLength = bytes;
  return readSchool(writeGlb(gltf, chunks));
}
// Two rooms: west and east of x = 10. `sees` gives the marks of a triangle by its middle.
function write(raw, sees) {
  const piece = new Int32Array(cells);
  for (let x = 1; x < 20; x += .25) for (let y = .5; y < 3; y += .25) for (let z = 1; z < 10; z += .25) piece[rooms.cellAt([x, y, z])] = x < 10 ? 1 : 2;
  const asked = raw.soup(raw.entries, {number: true}), seen = new Uint8Array(asked.length / 9), kinds = new Uint8Array(seen.length);
  for (const entry of raw.entries) for (const first of entry.first) for (let t = first; t < first + entry.index.length / 3; t++) {
    const o = t * 9, middle = [0, 1, 2].map(k => (asked[o + k] + asked[o + k + 3] + asked[o + k + 6]) / 3);
    kinds[t] = entry.loose ? 2 : 0;
    seen[t] = sees(middle, entry.name);
  }
  const {bytes, stats} = writeSchool({...raw, asked, seen, kinds, air: {piece}});
  return {bytes, stats, ...readGlb(Buffer.from(bytes))};
}
const triangles = ({gltf}, name) => gltf.nodes.reduce((sum, node) => sum + gltf.meshes[node.mesh].primitives.filter(({material}) => gltf.materials[material].name === name)
  .reduce((own, {indices}) => own + gltf.accessors[indices].count / 3, 0) * (node.extensions ? gltf.accessors[node.extensions.EXT_mesh_gpu_instancing.attributes.TRANSLATION].count : 1), 0);

test('only the faces somebody can see are left, sorted by rooms', () => {
  const raw = school([{name: 'wall_int', size: [.2, 3, 9], at: [[10, 1.5, 5]]}]);
  const out = write(raw, ([x]) => x < 9.95 ? 1 : x > 10.05 ? 1 : 0);
  assert.equal(triangles(out, 'wall_int'), 4, 'two big sides of the wall');
  assert.deepEqual([out.stats.unseen, out.stats.all], [8, 12]);
});

test('a sliver no pixel caught stays next to the face it continues', () => {
  const raw = school([{name: 'wall_int', size: [4, .004, .2], at: [[5, 1, 5]]}]);
  const edges = new Set(), out = write(raw, ([x, y]) => { const top = y > 1.001; if (top && !edges.size) { edges.add(x); return 1; } return 0; });
  assert.equal(out.stats.mended, 0, 'a wide face is not a sliver');
  const strip = school([{name: 'wall_int', size: [4, 1, .004], at: [[5, 1, 5]]}]);
  let first = true;
  const kept = write(strip, ([, y]) => { if (y > 1.49 && first) { first = false; return 1; } return 0; });
  assert.equal(kept.stats.mended, 1, 'the other half of the narrow edge');
});

test('a wall cut into strips is one face again, unless a neighbour holds its corners', () => {
  const wall = {name: 'wall_int', size: [.2, 3, 8], cuts: 4, at: [[5, 1.5, 5]]};
  const alone = write(school([wall]), () => 1);
  assert.equal(triangles(alone, 'wall_int'), 12);
  assert.deepEqual([alone.stats.triangles, alone.stats.simplified], [12, 180]);
  const both = write(school([wall, {name: 'plinth', size: [.2, .1, 8], cuts: 4, at: [[5, 3.05, 5]]}]), () => 1);
  assert.ok(triangles(both, 'wall_int') > 12, 'the corners it shares with the plinth stay');
  assert.ok(triangles(both, 'wall_int') < 100);
});

test('one paint of many zones is one surface', () => {
  const at = x => [[x, 1, 5]], size = [1, 1, 1], names = ['краска 108 · 42 · 1-2-1', 'краска 108 · 42 · 2-3-1', 'краска 108 · 62 · 1-2-1', 'steel.001', 'steel'];
  const out = write(school(names.map((name, i) => ({name, size, at: at(2 + i * 3)})), {'краска 108 · 62 · 1-2-1': {pbrMetallicRoughness: {roughnessFactor: .7}}}), () => 1);
  assert.deepEqual(out.gltf.materials.map(({name}) => name).sort(), ['steel', 'краска 108 · 42', 'краска 108 · 62']);
  assert.equal(triangles(out, 'краска 108 · 42'), 24);
});

test('repeated furniture is one mesh with a list of places for every room', () => {
  const places = Array.from({length: 12}, (_, i) => [2 + i * 1.5, .5, 5]);
  const raw = school([{name: 'chair_beech', size: [.4, .9, .4], cuts: 5, at: places}]);
  const out = write(raw, ([x]) => x < 16 ? 1 : 0), nodes = out.gltf.nodes;
  assert.equal(out.gltf.meshes.length, 1);
  assert.equal(nodes.length, 2);
  assert.equal(triangles(out, 'chair_beech'), 10 * 300, 'two chairs nobody sees are gone, the others are whole');
});

test('what lies in a locker is there when it opens', () => {
  const raw = school([
    {name: 'locker_steel', size: [.4, 1.8, .5], at: [[3, .9, 3]]},
    {name: 'полка', size: [.3, .02, .4], at: [[3, 1, 3], [6, 1, 3]]},
    {name: 'bag_navy', size: [.2, .3, .2], at: [[3, .4, 3], [6, .4, 3]]},
  ]);
  const out = write(raw, (_, name) => name === 'locker_steel' ? 1 : 0);
  assert.equal(triangles(out, 'полка'), 12);
  assert.equal(triangles(out, 'bag_navy'), 12);
});

test('a leaf before a wall or over a drop is only a drawn one', () => {
  const leaf = (x, y = 1) => ({middle: new Vector3(x, y, 5), across: new Vector3(0, 0, 1), along: new Vector3(1, 0, 0), width: .9, box: {min: {y: 0}, max: {y: 2.06}}});
  const boxes = [[[40, .2, 20], [20, -.1, 5]], [[2, 3, .1], [6, 1.5, 5.25]], [[2, 3, .1], [10, 1.5, 6]]];
  const corners = boxes.flatMap(([size, at]) => { const box = new BoxGeometry(...size).translate(...at).toNonIndexed(); return [...box.attributes.position.array]; });
  const leaves = [leaf(3), leaf(6), leaf(10), leaf(15, 3)];
  assert.deepEqual(drawnLeaves(leaves, [treeOf(new Float32Array(corners))]).map(one => leaves.indexOf(one)), [1, 3]);
});

test('places to look from stay spread over the school', () => {
  const list = [];
  for (let i = 0; i < 4000; i++) list.push({x: i % 40 / 10, y: 1 + i % 7 / 10, z: i / 1000, out: false, weight: i % 7 ? 1 : 6});
  list.push({x: 30, y: 1, z: 30, out: true});
  const {eyes, tiles} = choosePlaces(list, {seed: 3, most: 50});
  assert.equal(eyes.length / 4, 51);
  assert.equal(new Set(tiles).size, 2);
  assert.equal(eyes[50 * 4 + 3], 1);
});

test('a second set of colours stands in for a blank first one', () => {
  const white = [1, 1, 1], green = [0, .5, .25];
  const first = paints => {
    const out = write(school([{name: 'leaf', size: [1, 1, 1], at: [[5, 1, 5]], paints}]), () => 1), {attributes} = out.gltf.meshes[0].primitives[0];
    assert.equal(attributes.COLOR_1, undefined);
    return [...readAccessor(out, attributes.COLOR_0).array.subarray(0, 3)].map(value => +(value / 65535).toFixed(2));
  };
  assert.deepEqual(first([white, green]), green);
  assert.deepEqual(first([green, white]), green);
});

// Where the paint `name` ends along an axis after its layers were parted.
function edge(things, name, axis, end) {
  const out = write(school(things), () => 1), {gltf} = readGlb(liftLayers(Uint8Array.from(out.bytes)).bytes);
  const boxes = gltf.meshes.flatMap(mesh => mesh.primitives).filter(({material}) => gltf.materials[material].name === name).map(({attributes}) => gltf.accessors[attributes.POSITION]);
  return Math[end](...boxes.map(box => box[end][axis]));
}

test('a print closer than half a millimetre to its wall is lifted, a deeper one is not', () => {
  const wall = {name: 'wall_int', size: [.2, 3, 9], at: [[10, 1.5, 5]]}, print = gap => ({name: 'листы 108 · 1', size: [.01, 1, 1], at: [[10.095 + gap, 1.5, 5]]});
  assert.ok(Math.abs(edge([wall, print(.0002)], 'листы 108 · 1', 0, 'max') - 10.1005) < 2e-5);
  assert.ok(Math.abs(edge([wall, print(0)], 'листы 108 · 1', 0, 'max') - 10.1005) < 2e-5, 'in one plane the print comes out on top');
  assert.ok(Math.abs(edge([wall, print(.004)], 'листы 108 · 1', 0, 'max') - 10.104) < 2e-5);
  assert.ok(Math.abs(edge([wall, print(.0002)], 'wall_int', 0, 'max') - 10.1) < 2e-5, 'the wall stays');
});

test('a floor stays in its place, the wall below ends lower', () => {
  const things = [{name: 'floor_f2', size: [6, .1, 6], at: [[5, 1.95, 5]]}, {name: 'wall_int', size: [.2, 1, 6], at: [[5, 1.5, 5]]}];
  assert.ok(Math.abs(edge(things, 'floor_f2', 1, 'max') - 2) < 2e-5);
  assert.ok(Math.abs(edge(things, 'wall_int', 1, 'max') - 1.9995) < 2e-5);
});

test('positions come out of the packing within an eighth of a millimetre', () => {
  const folder = mkdtempSync(join(tmpdir(), 'fine-')), file = name => join(folder, name);
  try {
    writeFileSync(file('in.glb'), write(school([{name: 'wall_int', size: [130, 3, 90], at: [[65.0003, 1.5, 45]]}, {name: 'листы 108 · 1', size: [.01, 1.0007, 1], at: [[130.0008, 1.5, 45]]}]), () => 1).bytes);
    const pack = (out, ...args) => { execFileSync(process.execPath, ['node_modules/gltfpack/cli.js', '-i', file('in.glb'), '-o', file(out), '-km', '-kn', '-cc', ...args]); return readFileSync(file(out)); };
    const end = ({gltf}, name, axis) => Math.max(...gltf.meshes.flatMap(mesh => mesh.primitives).filter(({material}) => gltf.materials[material].name === name).map(({attributes}) => gltf.accessors[attributes.POSITION].max[axis]));
    const rounded = pack('packed.glb', '-vp', '16', '-vpf', '-vtf'), {bytes, worst} = finePositions(rounded, pack('exact.glb', '-noq'));
    assert.ok(worst > .0002, 'the packing had moved something');
    for (const [name, axis, value] of [['wall_int', 0, 130.0003], ['листы 108 · 1', 0, 130.0058], ['листы 108 · 1', 1, 2.00035]])
      assert.ok(Math.abs(end(readGlb(bytes), name, axis) - value) < .000125, `${name} ends at ${end(readGlb(bytes), name, axis)}`);
  } finally { rmSync(folder, {recursive: true}); }
});
