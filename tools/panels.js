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
const panels=[], metals=[], glasses=[];
scene.traverse(mesh=>{
  const target={door_oak:panels,stainless:metals,door_glass:glasses}[mesh.material?.name];
  if(!target || !mesh.geometry.index) return;
  for(const part of splitParts(mesh)){
    const bounds=part.bounds.clone().applyMatrix4(mesh.matrixWorld);
    const size=bounds.getSize(new Vector3());
    if(target===panels && Math.abs(size.y-2.05)>.02) continue;
    target.push({bounds,size,mesh});
  }
});
for(const p of panels){const c=p.bounds.getCenter(new Vector3());if(c.distanceTo(new Vector3(83.45,4.62,34.22))<2.3)console.log(c.toArray(),p.bounds.min.toArray(),p.bounds.max.toArray());}