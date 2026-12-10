// Reports how the published map's furniture groups into whole pieces, using the game's own
// scanner (school-props.js): node tools/audit_props.mjs [path to a school .glb]. Anything that is
// not a whole, supported object stays part of the map, so this shows what players can move.
import fs from 'node:fs';
globalThis.createImageBitmap = async () => ({width: 1, height: 1, close() {}});
globalThis.self = globalThis;
const {GLTFLoader} = await import('three/addons/loaders/GLTFLoader.js');
const {MeshoptDecoder} = await import('three/addons/libs/meshopt_decoder.module.js');
const {scanSchoolProps} = await import('../school-props.js');

const manifest = JSON.parse(fs.readFileSync(new URL('../dist/school-map.json', import.meta.url), 'utf8'));
const file = process.argv[2] ?? new URL('../dist/' + manifest.geometry.url, import.meta.url);
const bytes = fs.readFileSync(file);
const gltf = await new Promise((resolve, reject) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  .parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '', resolve, reject));
gltf.scene.updateMatrixWorld(true);
const meshes = [];
gltf.scene.traverse(mesh => { if (mesh.isMesh) meshes.push(mesh); });
const {entries, pieceStats} = scanSchoolProps(meshes);
const byFamily = {};
for (const entry of entries) byFamily[entry.family] = (byFamily[entry.family] ?? 0) + 1;
console.log('movable whole pieces:', entries.length, byFamily);
console.log('left in the map:', pieceStats);
