// The school of the solo Hunt outside a browser: the same map, local repairs,
// doors and collision primitives as in the game.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Raycaster} from 'three';
import {acceleratedRaycast, computeBoundsTree} from 'three-mesh-bvh';
import {navigationURL, readArenaNavigation} from '../arena-navigation.js';
import {installDoors} from '../doors.js';
import {createArenaRaycast} from '../hunt-arena.js';
import {recessLk3Entrance} from '../lk3-recess.js';
import {createNearestHit} from '../nearest-hit.js';
import {fitLibraryEntrance, registerLibraryDoors} from '../structural-library.js';
import {clearF2CorridorBlocker} from '../structural-corridor-f2.js';
import {closeInfoCenterFascia} from '../structural-infocenter-fascia.js';
import {restoreLoungeF2} from '../structural-lounge-f2.js';
import {removeMarkedLoungeLockerBank} from '../lounge-end-locker-bank.js';
import {applyGroundFloorReview, restoreOralHall} from '../oral-hall.js';
import {makeFlightMeshSweep} from '../player-clearance.js';
import {repairRC07Fixtures} from '../rc07-fixtures.js';
import {repairStairEntry} from '../stair-entry.js';
import {readV107MapSource} from './build-v107-map.mjs';
import {loadMapScene} from './check_map_geometry.js';

const read = name => readFileSync(new URL('../' + name, import.meta.url));

// Reuse the shipping collision primitives and Solo preparation, not the online authority's door state.
export async function soloHuntSchool(rc07 = true, v107 = false) {
  const root = rc07 || v107 ? 'dist/room-305/' : 'dist/';
  const map = JSON.parse(read(root + (v107 ? 'school-v107.json' : 'school-map.json')));
  const bytes = v107 ? await readV107MapSource(map.geometry) : rc07 ? Buffer.concat([0,1].map(i => read('preview-assets/room-305/school.glb.part' + i)))
    : read(root + map.geometry.url);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), map.geometry.sha256);
  const scene = await loadMapScene(bytes);
  repairStairEntry(scene, map.geometry.sha256);
  if (rc07 && !v107) {
    clearF2CorridorBlocker(scene);
    applyGroundFloorReview(scene);
    restoreLoungeF2(scene);
    repairRC07Fixtures(scene);
    restoreOralHall(scene);
    closeInfoCenterFascia(scene);
    removeMarkedLoungeLockerBank(scene);
  }
  const doors = installDoors(scene, {extended: true, room305: rc07 || v107, shut:map.shutDoors});
  if (rc07 && !v107) {
    registerLibraryDoors(doors, fitLibraryEntrance(scene));
    recessLk3Entrance(scene, doors, {preserveStair: true});
  }
  for (const hinge of new Set(doors.values())) hinge.rotation.y = hinge.userData.defaultAngle ?? 0;
  scene.updateMatrixWorld(true);
  const meshes = scene.getObjectsByProperty('isMesh', true);
  for (const mesh of meshes) {
    mesh.geometry.boundsTree ??= computeBoundsTree.call(mesh.geometry);
    if (!mesh.isInstancedMesh) mesh.raycast = acceleratedRaycast;
  }
  const cast = createArenaRaycast(meshes);
  const arena = readArenaNavigation(JSON.parse(read(root + navigationURL(map, {currentRoom:v107}))), map, cast);
  const ray = new Raycaster();
  ray.firstHitOnly = true;
  return {map, arena, cast, hit: createNearestHit(ray, meshes), sweep: makeFlightMeshSweep(meshes, .30)};
}
