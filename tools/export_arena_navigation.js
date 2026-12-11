import {readFile} from 'node:fs/promises';
import {Mesh} from 'three';
import {acceleratedRaycast} from 'three-mesh-bvh';
import {buildSchoolHuntArena, createArenaRaycast} from '../hunt-arena.js';
import {makeArenaNavigation, readArenaNavigation} from '../arena-navigation.js';
import {loadMapCollision} from './check_map_geometry.js';

export async function encodeSchoolNavigation(bytes, map, {compareWorker = false} = {}) {
  const {sourceMeshes, meshes} = await loadMapCollision(bytes, {extended: true});
  const prior = Mesh.prototype.raycast;
  Mesh.prototype.raycast = acceleratedRaycast;
  try {
    const generate = collision => {
      const hit = createArenaRaycast(collision);
      const {arena, origin} = buildSchoolHuntArena(map, hit);
      const info = makeArenaNavigation(map, arena, origin);
      // Exercise the browser parser against the very graph being exported.
      readArenaNavigation(info, map, hit);
      return JSON.stringify(info) + '\n';
    };
    const browser = generate(sourceMeshes);
    if (compareWorker && browser !== generate(meshes)) throw new Error('Worker and browser navigation differ');
    return browser;
  } finally {
    Mesh.prototype.raycast = prior;
  }
}

export async function verifySchoolNavigation(path, bytes, map) {
  const existing = await readFile(path, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (existing === null) return false;
  if (existing !== await encodeSchoolNavigation(bytes, map)) {
    throw new Error('School navigation sidecar differs from the full runtime graph: ' + path);
  }
  return true;
}
