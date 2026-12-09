// Reports how the published map's furniture groups into whole pieces, using the same rules as
// the game: node tools/audit_props.mjs [path to a school .glb]. Anything that is not a whole,
// supported object stays static in the game, so this shows what players can and cannot move.
import fs from 'node:fs';
globalThis.createImageBitmap = async () => ({width: 1, height: 1, close() {}});
globalThis.self = globalThis;
const {GLTFLoader} = await import('three/addons/loaders/GLTFLoader.js');
const {MeshoptDecoder} = await import('three/addons/libs/meshopt_decoder.module.js');
const {splitParts} = await import('../doors.js');
const {groupPieces} = await import('../prop-groups.js');
const {propProfiles, hardwareMaterials} = await import('../school-physics.js');

const manifest = JSON.parse(fs.readFileSync(new URL('../dist/school-map.json', import.meta.url), 'utf8'));
const file = process.argv[2] ?? new URL('../dist/' + manifest.geometry.url, import.meta.url);
const bytes = fs.readFileSync(file);
const gltf = await new Promise((resolve, reject) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  .parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '', resolve, reject));
gltf.scene.updateMatrixWorld(true);

const parts = [], names = new Map();
let id = 0;
gltf.scene.traverse(mesh => {
  if (!mesh.isMesh || mesh.isInstancedMesh || !mesh.geometry.index) return;
  const name = mesh.material?.name ?? '';
  const profile = propProfiles.find(item => item.test.test(name));
  if (!profile && !hardwareMaterials.test(name)) return;
  for (const part of splitParts(mesh)) {
    names.set(id, name);
    parts.push({id: id++, kind: profile ? 'prop' : 'hardware', family: profile?.id, exclusive: name === 'steel_black', box: part.bounds.clone().applyMatrix4(mesh.matrixWorld)});
  }
});
const {pieces, rejected} = groupPieces(parts, {limits: family => propProfiles.find(item => item.id === family)});
const count = (list, key) => list.reduce((all, item) => ({...all, [key(item)]: (all[key(item)] ?? 0) + 1}), {});
console.log('movable whole pieces:', pieces.length, count(pieces, piece => piece.family));
console.log('left static:', rejected.length, count(rejected, item => item.reason + ' ' + propProfiles.find(p => p.test.test(names.get(item.ids[0])))?.id));
