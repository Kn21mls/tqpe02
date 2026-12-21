import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {validateSchoolMap} from '../school-map.js';
import {checkSpawnGeometry, readPackedMapJSON} from './check_map_geometry.js';
import {partBytes} from '../rc07-transfer.js';

const site = new URL('../dist/room-305/', import.meta.url);
const inputs = new URL('../preview-assets/v101/', import.meta.url);
const manifest = new URL('school-v101.json', site);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const partUrl = i => new URL('school.glb.part' + i, inputs);
const chunks = bytes => Array.from({length: Math.ceil(bytes.length / partBytes)}, (_, i) =>
  bytes.subarray(i * partBytes, (i + 1) * partBytes));

function makeMap(bytes, reference) {
  const {schemaVersion, coordinateSystem, defaultSpawnId, spawns, operatorsReview} = reference;
  const sha256 = sha(bytes);
  const map = {schemaVersion, coordinateSystem,
    geometry: {url: 'maps/school-' + sha256.slice(0, 16) + '.glb', sha256, bytes: bytes.length},
    defaultSpawnId, spawns, operatorsReview};
  return validateSchoolMap({...map, version: sha(JSON.stringify(map))});
}

export async function buildV101Map({check = false} = {}) {
  const map = validateSchoolMap(JSON.parse(await readFile(manifest, 'utf8')));
  const count = Math.ceil(map.geometry.bytes / partBytes);
  const parts = await Promise.all(Array.from({length: count}, (_, i) => readFile(partUrl(i))));
  const bytes = Buffer.concat(parts);
  const expected = makeMap(bytes, map);
  if (map.version !== expected.version || map.geometry.sha256 !== expected.geometry.sha256 ||
      map.geometry.bytes !== bytes.length ||
      parts.some((part, i) => part.length !== Math.min(partBytes, bytes.length - i * partBytes))) {
    throw Error('v101 map parts or manifest are stale');
  }
  if (check) await checkSpawnGeometry(bytes, map.spawns, map.defaultSpawnId, map.operatorsReview?.entry);
  const emit = async (name, expectedBytes) => {
    const path = new URL(name, site);
    if (check) {
      if (!(await readFile(path)).equals(expectedBytes)) throw Error('Stale v101 output: ' + name);
    } else await writeFile(path, expectedBytes);
  };
  await emit(map.geometry.url, bytes);
  await Promise.all(parts.map((part, i) => emit(map.geometry.url + '.part' + i, part)));
  console.log('Validated v101 Solo map ' + map.geometry.sha256.slice(0, 16));
  return {map, source:bytes};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const path = process.argv[2];
  if (path && path !== '--check') {
    const bytes = await readFile(path);
    const {images} = readPackedMapJSON(bytes);
    if (images.some(image => image.uri || /^(IMG_|Ardan )/i.test(image.name ?? ''))) {
      throw Error('v101 contains external images or source photographs');
    }
    const reference = JSON.parse(await readFile(new URL('school-map.json', site), 'utf8'));
    const map = makeMap(bytes, reference);
    await checkSpawnGeometry(bytes, map.spawns, map.defaultSpawnId, map.operatorsReview?.entry);
    await mkdir(inputs, {recursive:true});
    await Promise.all(chunks(bytes).map((part, i) => writeFile(partUrl(i), part)));
    await writeFile(manifest, JSON.stringify(map, null, 2) + '\n');
  }
  await buildV101Map({check: path === '--check'});
}
