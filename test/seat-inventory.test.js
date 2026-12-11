import assert from 'node:assert/strict';
import test from 'node:test';
import {inventorySeats, validateSeatAnchors} from '../tools/seat-inventory.js';
import {readPackedMapJSON} from '../tools/check_map_geometry.js';

const withNodes = (nodes, roots = nodes.map((_, i) => i)) => ({nodes, scenes: [{nodes: roots}]});
const anchor = (id, pose, extra = {}) => ({
  name: id,
  extras: {nis_pose: pose},
  ...extra,
});

test('only real packed seat marker metadata is returned as authored', () => {
  const gltf = withNodes([
    {name: 'prop.f2.213.chair.04', children: [1]},
    {name: 'Empty', extras: {nis_id: 'seat.213.04', nis_pose: 'sit-chair'}},
    anchor('seat.hall.01', 'sit-bench'),
    anchor('seat.305.03', 'sit-sofa'),
  ], [0, 2, 3]);
  const before = JSON.stringify(gltf);
  const {valid, invalid} = validateSeatAnchors(gltf);
  assert.deepEqual(valid.map(({id, pose}) => [id, pose]), [
    ['seat.213.04', 'sit-chair'], ['seat.hall.01', 'sit-bench'], ['seat.305.03', 'sit-sofa'],
  ]);
  assert.deepEqual(invalid, []);
  assert.equal(JSON.stringify(gltf), before);
});

test('ambiguous, unsupported, geometry-backed and orphaned metadata is rejected', () => {
  const gltf = withNodes([
    anchor('seat.hall.01', 'sit-chair'),
    anchor('seat.hall.01', 'sit-sofa'),
    anchor('seat.hall.02', 'sit-armchair'),
    anchor('seat.03', 'sit-bench', {mesh: 0}),
    anchor('seat.305.01', 'sit-chair'),
    {name: 'seat.305.02', extras: {nis_id: 'seat.305.03', nis_pose: 'sit-chair'}},
    anchor('seat.hall.07', undefined),
    {name: 'Decor', extras: {nis_pose: 'sit-chair'}},
  ], [0, 1, 2, 3, 5, 6, 7]);
  const {valid, invalid} = validateSeatAnchors(gltf);
  assert.deepEqual(valid, []);
  assert.deepEqual(invalid.map(({issues}) => issues), [
    ['duplicate-id'], ['duplicate-id'], ['invalid-pose'],
    ['invalid-id', 'not-an-anchor-node'], ['not-in-default-scene'],
    ['conflicting-id'], ['invalid-pose'], ['invalid-id'],
  ]);
});

test('legacy maps can show whole chairs and ambiguous sofas without inventing seats', () => {
  const meshes = [{material: [{name: 'chair_beech'}, {name: 'f3_leather_brown'}]}, {material: {name: 'chair_beech'}},
    {material: {name: 'floor_carpet'}}];
  const scanner = {entries: [{id: 'chair_beech#3', family: 'chair', name: 'chair_beech'}, {id: 'desk#1', family: 'desk'}], pieceStats: {incomplete: 41}};
  const report = inventorySeats({}, meshes, scanner);
  assert.deepEqual(report.anchors, {valid: [], invalid: []});
  assert.deepEqual(report.furniture.chair, {
    evidence: 'whole-candidates', wholePropIds: ['chair_beech#3'], detectedMaterials: ['chair_beech'], unclassifiedMaterials: [], authoredIds: [],
  });
  assert.deepEqual(report.furniture.sofa, {
    evidence: 'unclassified-geometry', wholePropIds: [], detectedMaterials: ['f3_leather_brown'], unclassifiedMaterials: ['f3_leather_brown'], authoredIds: [],
  });
  assert.deepEqual(report.furniture.bench, {
    evidence: 'not-detected', wholePropIds: [], detectedMaterials: [], unclassifiedMaterials: [], authoredIds: [],
  });
  assert.deepEqual(report.scannerStats, {incomplete: 41});
});

test('authored anchor count is independent of the furniture detector', () => {
  const gltf = withNodes([anchor('seat.305.09', 'sit-bench')]);
  const {bench} = inventorySeats(gltf, [], {entries: [], pieceStats: {}}).furniture;
  assert.equal(bench.evidence, 'not-detected');
  assert.deepEqual(bench.authoredIds, ['seat.305.09']);
  assert.deepEqual(bench.wholePropIds, []);
});

test('binary glTF reader reports missing or truncated metadata', () => {
  assert.throws(() => readPackedMapJSON(Buffer.alloc(12)), /binary glTF/);
  const glb = Buffer.alloc(21);
  glb.write('glTF');
  glb.writeUInt32LE(2, 4);
  glb.writeUInt32LE(4, 12);
  glb.writeUInt32LE(0x4e4f534a, 16);
  assert.throws(() => readPackedMapJSON(glb), /Truncated binary glTF metadata/);
});
