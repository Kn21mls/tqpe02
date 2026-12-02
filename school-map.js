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
