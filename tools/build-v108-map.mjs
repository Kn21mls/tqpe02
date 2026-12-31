import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {validateSchoolMap} from '../school-map.js';
import {checkSpawnGeometry, readPackedMapJSON} from './check_map_geometry.js';
import {partBytes} from '../rc07-transfer.js';
import {readStreamGlb, writeGlb} from './build-map-stream.mjs';

const site = new URL('../dist/room-305/', import.meta.url);
const inputs = new URL('../preview-assets/v108/', import.meta.url);
const manifest = new URL('school-v108.json', site);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const partUrl = i => new URL('school.glb.part' + i, inputs);
const chunks = bytes => Array.from({length: Math.ceil(bytes.length / partBytes)}, (_, i) =>
  bytes.subarray(i * partBytes, (i + 1) * partBytes));

// The hall and the passage were rebuilt after the photographs: old starting points
// now hang over the open atrium, stand inside a bench or among the plants.
const moved = {
  atrium: {position: [70.5, 5.3, 34], direction: [0.283, -0.05, 0.958]},
  lounge: {position: [71, 5.15, 31], direction: [-0.087, -0.04, -0.995]},
  'glass-gallery': {position: [73, 5.2, 53.6], direction: [0, -0.03656, 0.999331]},
};

// gltfpack keeps WebP behind an extension. Every reader of this map expects the
// picture where PNG and JPEG are, and every browser the game runs in decodes it.
// One joint of an exit sign has no material in the .blend: it gets light paint.
function plainMap(bytes) {
  const {gltf, bin} = readStreamGlb(bytes);
  for (const node of gltf.nodes) if (/^room-\d+$/.test(node.name ?? '')) delete node.name;   // they only kept the rooms apart
  for (const texture of gltf.textures ?? []) {
    const webp = texture.extensions?.EXT_texture_webp;
    if (!webp) continue;
    texture.source = webp.source;
    delete texture.extensions;
  }
  for (const key of ['extensionsUsed', 'extensionsRequired']) {
    gltf[key] = gltf[key]?.filter(name => name !== 'EXT_texture_webp');
  }
  const bare = gltf.meshes.flatMap(mesh => mesh.primitives).filter(primitive => primitive.material === undefined);
  if (bare.length) {
    for (const primitive of bare) primitive.material = gltf.materials.length;
    gltf.materials.push({name: 'краска 108 · без материала',
      pbrMetallicRoughness: {baseColorFactor: [.8, .8, .8, 1], metallicFactor: 0, roughnessFactor: .62}, doubleSided: true});
  }
  return writeGlb(gltf, bin);
}

function makeMap(bytes, reference) {
  const {schemaVersion, coordinateSystem, defaultSpawnId, spawns, operatorsReview, shutDoors} = reference;
  const sha256 = sha(bytes);
  const map = {schemaVersion, coordinateSystem,
    geometry: {url: 'maps/school-' + sha256.slice(0, 16) + '.glb', sha256, bytes: bytes.length},
    defaultSpawnId, spawns, operatorsReview, shutDoors};
  return validateSchoolMap({...map, version: sha(JSON.stringify(map))});
}

export async function readV108MapSource(geometry) {
  const count = Math.ceil(geometry.bytes / partBytes);
  const parts = await Promise.all(Array.from({length: count}, (_, i) => readFile(partUrl(i))));
  const bytes = Buffer.concat(parts);
  if (geometry.bytes !== bytes.length || geometry.sha256 !== sha(bytes) ||
      parts.some((part, i) => part.length !== Math.min(partBytes, bytes.length - i * partBytes))) {
    throw Error('v108 map source parts do not match the manifest');
  }
  return bytes;
}

export async function buildV108Map({check = false} = {}) {
  const map = validateSchoolMap(JSON.parse(await readFile(manifest, 'utf8')));
  const bytes = await readV108MapSource(map.geometry);
  if (map.version !== makeMap(bytes, map).version) throw Error('v108 map manifest is stale');
  if (check) await checkSpawnGeometry(bytes, map.spawns, map.defaultSpawnId, map.operatorsReview?.entry);
  const emit = async (name, expectedBytes) => {
    const path = new URL(name, site);
    if (check) {
      if (!(await readFile(path)).equals(expectedBytes)) throw Error('Stale v108 output: ' + name);
    } else await writeFile(path, expectedBytes);
  };
  await emit(map.geometry.url, bytes);
  await Promise.all(chunks(bytes).map((part, i) => emit(map.geometry.url + '.part' + i, part)));
  console.log('Validated v108 Solo map ' + map.geometry.sha256.slice(0, 16));
  return {map, source:bytes};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const path = process.argv[2];
  if (path && path !== '--check') {
    // Doors with a wall, a drop or nothing behind them, as tools/cull-map.mjs found them.
    const {shut} = JSON.parse(await readFile(process.argv[3] ?? path.replace(/[^\\/]+$/, 'cull.json'), 'utf8'));
    const bytes = plainMap(await readFile(path));
    const {images} = readPackedMapJSON(bytes);
    if (images.some(image => image.uri || /^(IMG_|Ardan )/i.test(image.name ?? ''))) {
      throw Error('v108 contains external images or source photographs');
    }
    const reference = JSON.parse(await readFile(new URL('school-map.json', site), 'utf8'));
    // Room 305 has its real desks now, one of them at the old entry.
    reference.operatorsReview.entry.position = [39.2, 9.27, 38.9];
    reference.spawns = reference.spawns.map(spawn => ({...spawn, ...moved[spawn.id]}));
    reference.shutDoors = shut;
    console.log('Doors that stay shut:', shut.length);
    const map = makeMap(bytes, reference);
    await checkSpawnGeometry(bytes, map.spawns, map.defaultSpawnId, map.operatorsReview?.entry);
    await mkdir(inputs, {recursive:true});
    await Promise.all(chunks(bytes).map((part, i) => writeFile(partUrl(i), part)));
    await writeFile(manifest, JSON.stringify(map, null, 2) + '\n');
  }
  await buildV108Map({check: path === '--check'});
}
