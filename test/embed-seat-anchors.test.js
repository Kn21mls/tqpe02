import assert from 'node:assert/strict';
import test from 'node:test';
import {embedSeatAnchors} from '../tools/embed_seat_anchors.mjs';
import {Vector3, Quaternion} from 'three';
import {loadMapScene, readPackedMapJSON} from '../tools/check_map_geometry.js';
import {validateSeatAnchors} from '../tools/seat-inventory.js';

const asset = {
  asset: {version: '2.0'}, scene: 1,
  scenes: [{name: 'Not default', nodes: [0]}, {nodes: [1]}],
  nodes: [{name: 'other scene'}, {name: 'static geometry', mesh: 0}],
  buffers: [{byteLength: 4}], meshes: [{primitives: []}]
};
const tail = Buffer.from([4,0,0,0,0x42,0x49,0x4e,0, 11,22,33,44]);
function container(gltf) {
  const raw = Buffer.from(JSON.stringify(gltf));
  const json = Buffer.alloc(Math.ceil(raw.length/4)*4, 0x20);
  raw.copy(json);
  const header = Buffer.alloc(20);
  header.write('glTF',0);
  header.writeUInt32LE(2,4);
  header.writeUInt32LE(20+json.length+tail.length,8);
  header.writeUInt32LE(json.length,12);
  header.write('JSON',16);
  return Buffer.concat([header,json,tail]);
}
const seat = {id:'seat.fixture.01',pose:'sit-chair',translation:[3,2,-4],rotation:[.5,.5,.5,.5],private:'must not copy'};
const declaration = seats => ({schemaVersion:1,seats});

test('embeds only allowed metadata in the default scene and preserves binary chunks', () => {
  const raw = container(asset);
  const output = embedSeatAnchors(raw,declaration([seat]));
  const json = readPackedMapJSON(output);
  assert.deepEqual(json.nodes.slice(0,2),asset.nodes);
  assert.deepEqual(json.scenes,[asset.scenes[0],{nodes:[1,2]}]);
  assert.deepEqual(json.nodes[2], {
    name:seat.id, translation:seat.translation, rotation:seat.rotation,
    extras:{nis_id:seat.id,nis_pose:seat.pose}
  });
  assert.deepEqual(validateSeatAnchors(json).valid.map(item=>item.id),[seat.id]);
  assert.equal(output.readUInt32LE(8),output.length);
  assert.deepEqual(output.subarray(20+output.readUInt32LE(12)),tail);
  assert.deepEqual(readPackedMapJSON(raw),asset);
});

test('rejects malformed marks, duplicate IDs, bad transforms and re-embedding', () => {
  const raw = container(asset);
  for (const seats of [[],[seat,seat],[{...seat,id:'seat.tmp'}],[{...seat,pose:'generic'}],
    [{...seat,translation:[0,Infinity,0]}],[{...seat,rotation:[0,0,0,0]}]]) {
    assert.throws(()=>embedSeatAnchors(raw,declaration(seats)),/seat anchor|seat declaration/);
  }
  const embedded = embedSeatAnchors(raw,declaration([seat]));
  assert.throws(()=>embedSeatAnchors(embedded,declaration([seat])),/already contains/);
  assert.throws(()=>embedSeatAnchors(container({...asset,scene:5}),declaration([seat])),/default GLB scene/);
  assert.throws(()=>embedSeatAnchors(raw.subarray(0,-1),declaration([seat])),/Invalid binary/);
});


test('Three loads canonical ID from extras with the exported world transform', async () => {
  const raw = container({asset:{version:'2.0'}, scenes:[{nodes:[]}], nodes:[]});
  const output = embedSeatAnchors(raw, declaration([seat]));
  const scene = await loadMapScene(output);
  const marker = scene.children.find(node => node.userData.nis_id === seat.id);
  assert.ok(marker);
  assert.deepEqual(marker.userData.nis_pose, seat.pose);
  assert.deepEqual(marker.getWorldPosition(new Vector3()).toArray(), seat.translation);
  assert.deepEqual(marker.getWorldQuaternion(new Quaternion()).toArray(), seat.rotation);
});
