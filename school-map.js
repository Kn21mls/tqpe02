import {validateOperatorsReview} from './school-review.js';

export const requiredSpawnIds = ['atrium', 'glass-gallery', 'information-centre'];

export function validateSpawns(spawns) {
  if (!Array.isArray(spawns)) throw new Error('Missing map spawns');
  const ids = new Set();
  const vector = value => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
  for (const spawn of spawns) {
    if (!spawn || typeof spawn.id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(spawn.id) || ids.has(spawn.id)) {
      throw new Error('Invalid or duplicate map spawn ID: ' + spawn?.id);
    }
    if (typeof spawn.name !== 'string' || !spawn.name.trim() || !vector(spawn.position) || !vector(spawn.direction)
        || Math.abs(Math.hypot(...spawn.direction) - 1) > 0.001) {
      throw new Error('Invalid spawn position, direction or name: ' + spawn.id);
    }
    ids.add(spawn.id);
  }
  for (const id of requiredSpawnIds) {
    if (!ids.has(id)) throw new Error('Missing required map spawn: ' + id);
  }
  return ids;
}

export function validateSchoolMap(map) {
  if (map?.schemaVersion !== 1 || map.coordinateSystem !== 'gltf-y-up-metres'
      || typeof map.version !== 'string' || !/^[a-f0-9]{64}$/.test(map.version)
      || typeof map.geometry?.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(map.geometry.sha256)
      || map.geometry.url !== 'maps/school-' + map.geometry.sha256.slice(0, 16) + '.glb'
      || !Number.isSafeInteger(map.geometry.bytes) || map.geometry.bytes <= 0) {
    throw new Error('Invalid or unsupported school map manifest');
  }
  const ids = validateSpawns(map.spawns);
  if (!ids.has(map.defaultSpawnId)) throw new Error('Missing default map spawn: ' + map.defaultSpawnId);
  if (Object.hasOwn(map, 'operatorsReview')) validateOperatorsReview(map.operatorsReview);
  return map;
}

let pending;
export function loadSchoolMap() {
  pending ??= fetch('school-map.json', {cache: 'no-cache'}).then(response => {
    if (!response.ok) throw new Error('School map request failed: ' + response.status);
    return response.json();
  }).then(validateSchoolMap).catch(error => {
    pending = null;
    throw error;
  });
  return pending;
}

// The open part of the school (cells, panel sites, partition walls), baked by npm run build:arena for
// this exact map version. The query string keeps a cached copy from an older map out.
export async function loadSchoolArenaData(map) {
  const response = await fetch('school-arena.json?v=' + map.version.slice(0, 16));
  if (!response.ok) throw new Error('School arena request failed: ' + response.status);
  const data = await response.json();
  if (data?.version !== map.version) throw new Error('School arena and map versions differ');
  return data;
}

// A player can download the map while the room is still gathering. The tour
// consumes the same request when it opens, so entering early never downloads it twice.
let warmGeometry;

export function warmSchoolGeometry(geometry) {
  if (warmGeometry?.url === geometry.url) return;
  cancelSchoolWarmup();
  const controller = new AbortController();
  const entry = {url: geometry.url, controller, fraction: 0};
  entry.result = fetch(geometry.url, {signal: controller.signal, priority: 'low'})
    .then(async response => {
      if (!response.ok) return null;
      if (!response.body) {
        const buffer = await response.arrayBuffer();
        return buffer.byteLength === geometry.bytes ? buffer : null;
      }
      const data = new Uint8Array(geometry.bytes);
      const reader = response.body.getReader();
      let offset = 0;
      try {
        while (true) {
          const {done, value} = await reader.read();
          if (done) break;
          if (offset + value.length > data.length) {
            await reader.cancel();
            return null;
          }
          data.set(value, offset);
          offset += value.length;
          entry.fraction = offset / data.length;
          entry.onProgress?.(entry.fraction);
        }
      } finally {
        reader.releaseLock();
      }
      return offset === data.length ? data.buffer : null;
    }).catch(() => null);
  warmGeometry = entry;
}

export function takeWarmSchoolGeometry(geometry, onProgress) {
  if (warmGeometry?.url !== geometry.url) return null;
  const entry = warmGeometry;
  warmGeometry = null;
  entry.onProgress = onProgress;
  if (entry.fraction) onProgress(entry.fraction);
  return entry.result;
}

export function cancelSchoolWarmup() {
  warmGeometry?.controller.abort();
  warmGeometry = null;
}
