import {readFile} from 'node:fs/promises';
import {Matrix4} from 'three';

const format = 1;
export const schoolInteractionsURL = map => `maps/interactions-v${format}-${map.version}.json`;

export function packSchoolInteractions(map, interactions) {
  return {format, version: map.version, geometrySha256: map.geometry.sha256, interactions};
}

export function readSchoolInteractions(data, map) {
  const bad = () => { throw new Error('Invalid school interaction metadata'); };
  if (data?.format !== format || data.version !== map.version || data.geometrySha256 !== map.geometry.sha256) bad();
  const {covers, doors} = data.interactions ?? {};
  if (!Array.isArray(covers) || covers.length > 10000 || !Array.isArray(doors) || doors.length > 10000) bad();
  const vector = (value, n) => Array.isArray(value) && value.length === n &&
    value.every(item => typeof item === 'number' && Number.isFinite(item) && Math.abs(item) <= 1e6);
  const key = value => typeof value === 'string' && value.length > 0 && value.length <= 256;
  const coverIds = new Set(), doorKeys = new Set(), world = new Matrix4();
  for (const row of covers) {
    if (!key(row?.id) || coverIds.has(row.id) || !vector(row.entry, 3) || !vector(row.threshold, 3) ||
        (row.prop !== undefined && !key(row.prop))) bad();
    coverIds.add(row.id);
  }
  for (const row of doors) {
    if (!key(row?.key) || doorKeys.has(row.key) || !vector(row.center, 3) ||
        !vector(row.matrix, 16) || Math.abs(world.fromArray(row.matrix).determinant()) < 1e-10 ||
        !vector(row.min, 3) || !vector(row.max, 3) || row.min.some((value, index) => value > row.max[index])) bad();
    doorKeys.add(row.key);
  }
  return {covers, doors};
}

// This cache contains metadata, never a raycaster or colliders. Any read
// problem uses normal full-map generation; CI independently checks exact parity.
export async function readOptionalMapCache(url, decode) {
  try {
    return decode(JSON.parse(await readFile(url, 'utf8')));
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Optional map cache ignored:', error.message);
    return null;
  }
}
