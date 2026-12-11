import {createHash} from 'node:crypto';
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {validateSchoolMap} from '../school-map.js';
import {navigationURL} from '../arena-navigation.js';
import {encodeSchoolNavigation, verifySchoolNavigation} from './export_arena_navigation.js';
import {encodeSchoolInteractions, verifySchoolInteractions} from './export_school_interactions.js';
import {schoolInteractionsURL} from './school-map-cache.js';
import {checkSpawnGeometry} from './check_map_geometry.js';

const hash = value => createHash('sha256').update(value).digest('hex');
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const manifestPath = 'dist/school-map.json';

function makeManifest(bytes, spawns, defaultSpawnId, operatorsReview) {
  const sha256 = hash(bytes);
  const data = {
    schemaVersion: 1,
    coordinateSystem: 'gltf-y-up-metres',
    geometry: {url: 'maps/school-' + sha256.slice(0, 16) + '.glb', sha256, bytes: bytes.length},
    defaultSpawnId,
    spawns,
    ...(operatorsReview !== undefined ? {operatorsReview} : {})
  };
  return validateSchoolMap({...data, version: hash(JSON.stringify(data))});
}

const args = process.argv.slice(2);
const navigation = args.includes('--navigation');
const [command, meshPath, spawnsPath, reviewPath] = args.filter(arg => arg !== '--navigation');
const navigationPath = map => resolve(dirname(manifestPath), navigationURL(map));
const interactionsPath = map => resolve(dirname(manifestPath), schoolInteractionsURL(map));
if (command === 'verify') {
  const map = validateSchoolMap(await readJson(manifestPath));
  const bytes = await readFile(resolve(dirname(manifestPath), map.geometry.url));
  const expected = makeManifest(bytes, map.spawns, map.defaultSpawnId, map.operatorsReview);
  if (expected.version !== map.version || expected.geometry.sha256 !== map.geometry.sha256
      || expected.geometry.bytes !== map.geometry.bytes) throw new Error('Map asset or manifest hash mismatch');
  await checkSpawnGeometry(bytes, map.spawns, map.defaultSpawnId, map.operatorsReview?.entry);
  if (await verifySchoolNavigation(navigationPath(map), bytes, map)) {
    console.log('Validated precomputed navigation against the full runtime graph.');
  }
  if (await verifySchoolInteractions(interactionsPath(map), bytes, map)) {
    console.log('Validated precomputed room interactions against the full map.');
  }
  console.log('Validated map ' + map.version.slice(0, 12) + ' and ' + map.spawns.length + ' spawn points.');
} else if ((command === 'check' || command === 'publish') && meshPath && spawnsPath) {
  const previous = await readJson(manifestPath).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  const bytes = await readFile(meshPath);
  if (previous?.operatorsReview && !reviewPath) throw new Error('Supply the review anchors when replacing this map');
  const review = reviewPath ? await readJson(reviewPath) : undefined;
  const map = makeManifest(bytes, await readJson(spawnsPath), previous?.defaultSpawnId ?? 'atrium', review);
  if (previous) {
    const nextIds = new Set(map.spawns.map(spawn => spawn.id));
    for (const spawn of previous.spawns) {
      if (!nextIds.has(spawn.id)) throw new Error('Map update removed an existing spawn ID: ' + spawn.id);
    }
  }
  await checkSpawnGeometry(bytes, map.spawns, map.defaultSpawnId, map.operatorsReview?.entry);
  const sidecar = navigation ? await encodeSchoolNavigation(bytes, map, {compareWorker: true}) : null;
  const interactions = navigation ? await encodeSchoolInteractions(bytes, map) : null;
  if (command === 'check') {
    console.log('Validated candidate map ' + map.version.slice(0, 12));
    process.exit(0);
  }
  const assetPath = resolve(dirname(manifestPath), map.geometry.url);
  await mkdir(dirname(assetPath), {recursive: true});
  await writeFile(assetPath, bytes, {flag: 'wx'}).catch(async error => {
    if (error.code !== 'EEXIST' || hash(await readFile(assetPath)) !== map.geometry.sha256) throw error;
  });
  for (const [path, contents] of [[navigationPath(map), sidecar], [interactionsPath(map), interactions]]) {
    if (contents === null) continue;
    const temp = path + '.tmp';
    await writeFile(temp, contents);
    await rename(temp, path);
  }
  const temporaryPath = manifestPath + '.tmp';
  await writeFile(temporaryPath, JSON.stringify(map, null, 2) + '\n');
  await rename(temporaryPath, manifestPath);
  console.log('Published local map ' + map.version.slice(0, 12) + ' with ' + map.spawns.length + ' spawn points.');
} else {
  throw new Error('Usage: node tools/school_map.js verify | check/publish <school.glb> <spawns.json> [operators-review.json] [--navigation]');
}
