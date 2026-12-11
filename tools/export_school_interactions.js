import {readFile} from 'node:fs/promises';
import {describeSchool} from './export_arena_collision.js';
import {loadMapCollision} from './check_map_geometry.js';
import {packSchoolInteractions, readSchoolInteractions} from './school-map-cache.js';

export async function encodeSchoolInteractions(bytes, map) {
  const inputs = await loadMapCollision(bytes, {extended: true});
  const data = packSchoolInteractions(map, describeSchool(inputs));
  readSchoolInteractions(data, map);
  return JSON.stringify(data) + '\n';
}

export async function verifySchoolInteractions(path, bytes, map) {
  const existing = await readFile(path, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (existing === null) return false;
  if (existing !== await encodeSchoolInteractions(bytes, map)) {
    throw new Error('School interaction metadata differs from full-map descriptors: ' + path);
  }
  return true;
}
