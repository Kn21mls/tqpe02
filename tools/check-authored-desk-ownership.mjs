// Optional exact-map ownership check: node tools/check-authored-desk-ownership.mjs
// This does not execute gameplay, alter GLB geometry or remove physics collisions.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {splitParts} from '../doors.js';
import {scanSchoolProps} from '../school-props.js';

const mapHash = 'd61c2ff1fe8ce791fad3e165a74e39bf0a0a3c1cb1df8f81c4e3c0f63e8d0e66';
const dist = new URL('../dist/', import.meta.url);
const map = JSON.parse(readFileSync(new URL('school-map.json', dist), 'utf-8'));
assert.equal(map.geometry.sha256, mapHash, 'fixture belongs only to the known school GLB');
const source = readFileSync(new URL(map.geometry.url, dist));
assert.equal(createHash('sha256').update(source).digest('hex'), mapHash, 'original map bytes');
const jsonLength = source.readUInt32LE(12);
const doc = JSON.parse(source.subarray(20, 20 + jsonLength));
// Node cannot decode image textures; remove only texture references while keeping every
// primitive, node, material name and binary geometry byte unchanged.
function omitTextures(value) {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (/Texture$/.test(key)) delete value[key];
    else omitTextures(child);
  }
}
omitTextures(doc.materials);
delete doc.images;
delete doc.textures;
delete doc.samplers;
const rawJson = Buffer.from(JSON.stringify(doc));
const json = Buffer.concat([rawJson, Buffer.alloc((4 - rawJson.length % 4) % 4, 32)]);
const header = Buffer.from(source.subarray(0, 20));
header.writeUInt32LE(json.length + source.length - jsonLength, 8);
header.writeUInt32LE(json.length, 12);
const packed = Buffer.concat([header, json, source.subarray(20 + jsonLength)]);
const {scene: model} = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  .parseAsync(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength), '');

model.updateMatrixWorld(true);
const meshes = [];
model.traverse(object => { if (object.isMesh) meshes.push(object); });
const catalogue = scanSchoolProps(meshes);
const id = 'desk_laminate_001#zerjeq';
const desk = catalogue.entries.find(entry => entry.id === id);
assert.ok(desk && desk.mass === 24, 'known authored desk remains in the catalogue');
const steel = meshes.find(mesh => mesh.name === 'mesh_30_8' && mesh.material?.name === 'steel_black');
assert.ok(steel, 'known authored steel mesh exists');

const exactBounds = box => [box.min.toArray(), box.max.toArray()];
const rules = catalogue.entryFromSource.get(steel);
const parts = splitParts(steel).map(part => ({
  box: part.bounds.clone().applyMatrix4(steel.matrixWorld),
  owners: new Set(part.triangles.map(index => rules?.get(index)?.id).filter(Boolean)),
  triangles: part.triangles.length / 3,
}));
const [base] = parts.filter(part => part.owners.has(id));
assert.ok(base && base.triangles === 12, 'thin base belongs to the moving compound');
assert.deepEqual(exactBounds(base.box), [
  [115.7578125, 4.35986328125, 63.2109375],
  [115.9453125, 4.373046875, 63.328125],
]);
const stem = parts.find(part => part.box.min.x === 115.828125 &&
  part.box.min.z === 63.2578125 && part.box.min.y === base.box.max.y);
assert.ok(stem && stem.triangles === 12, 'separate stem begins at the base top');
assert.equal(stem.owners.size, 0, 'stem has no moving owner on the audited export');
assert.deepEqual(exactBounds(stem.box), [
  [115.828125, 4.373046875, 63.2578125],
  [115.875, 4.4521484375, 63.28125],
]);
console.log(JSON.stringify({id, mass: desk.mass, base: exactBounds(base.box),
  stem: exactBounds(stem.box), stemOwners: [...stem.owners], map: mapHash}, null, 2));
