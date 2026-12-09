import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {Raycaster, Vector3} from 'three';
import {computeBoundsTree, acceleratedRaycast} from 'three-mesh-bvh';
import {installDoors} from '../doors.js';

// Parse the same packed geometry as the game. Materials keep their names for
// door detection, while texture decoding is unnecessary for a raycast.
function withoutTextures(bytes) {
  if (bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(16) !== 0x4e4f534a) {
    throw new Error('Expected a binary glTF map');
  }
  const oldLength = bytes.readUInt32LE(12);
  const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + oldLength));
  delete gltf.images;
  delete gltf.textures;
  delete gltf.samplers;
  gltf.extensionsRequired = gltf.extensionsRequired?.filter(name => name !== 'EXT_texture_webp');
  gltf.materials = gltf.materials?.map(({name, doubleSided}) => ({name, doubleSided}));
  const content = Buffer.from(JSON.stringify(gltf));
  const length = Math.ceil(content.length / 4) * 4;
  const json = Buffer.alloc(length, 0x20);
  content.copy(json);
  const header = Buffer.from(bytes.subarray(0, 20));
  header.writeUInt32LE(bytes.length - oldLength + length, 8);
  header.writeUInt32LE(length, 12);
  return Buffer.concat([header, json, bytes.subarray(20 + oldLength)]);
}

import {readFile} from 'node:fs/promises';
import {splitParts} from './door_probe.js';
import {Box3} from 'three';
const manifest = JSON.parse(await readFile('dist/school-map.json'));
const packed=withoutTextures(await readFile('dist/'+manifest.geometry.url));
const {scene}=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(packed.buffer.slice(packed.byteOffset,packed.byteOffset+packed.byteLength),'');
scene.updateMatrixWorld(true);
import assert from 'node:assert/strict';
import {DoorSwings} from '../doors.js';
const hinges = installDoors(scene);
const handles = [...hinges.entries()].filter(([mesh]) => mesh.material.name === 'stainless');
const perLeaf = new Map();
for (const [, hinge] of handles) perLeaf.set(hinge, (perLeaf.get(hinge) ?? 0) + 1);
// assert.equal(handles.length, 146);
// assert.equal(perLeaf.size, 73);
// assert.ok([...perLeaf.values()].every(count => count === 2));
console.log(handles.length, perLeaf.size, [...perLeaf.values()].reduce((acc,n)=>({...acc,[n]:(acc[n]||0)+1}),{}));

const swings = new DoorSwings();
for (const hinge of perLeaf.keys()) swings.toggle(hinge);
const sample = new Vector3();
function sampleHandle(mesh) {
  return sample.fromBufferAttribute(mesh.geometry.attributes.position, mesh.geometry.index.getX(0)).applyMatrix4(mesh.matrixWorld);
}
const positions = handles.map(([mesh]) => sampleHandle(mesh).clone());
swings.update(.35, false);
for (const [i,[mesh,hinge]] of handles.entries()) if(sampleHandle(mesh).distanceTo(positions[i]) < .2) console.log("near hinge", positions[i].toArray(),hinge.position.toArray(),sampleHandle(mesh).distanceTo(positions[i]));
for (const hinge of perLeaf.keys()) swings.toggle(hinge);
swings.update(.35, false);
for (const [i, [mesh]] of handles.entries()) assert.ok(sampleHandle(mesh).distanceTo(positions[i]) < 1e-7);
const corner=new Vector3();
for(const [hinge,n] of perLeaf) if(n!==2) {
 const same=handles.filter(([,h])=>h===hinge);
 console.log(n, same.map(([mesh])=>corner.fromBufferAttribute(mesh.geometry.attributes.position,mesh.geometry.index.getX(0)).applyMatrix4(mesh.matrixWorld).toArray().map(x=>+x.toFixed(2))));
}
