import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {Group, Raycaster, Scene, Vector3} from 'three';
import {acceleratedRaycast, computeBoundsTree} from 'three-mesh-bvh';
import {navigationURL, readArenaNavigation} from '../arena-navigation.js';
import {DoorSwings, installDoors} from '../doors.js';
import {createHuntSession} from '../hunt.js';
import {createArenaRaycast} from '../hunt-arena.js';
import {findSchoolPanelSites, pickSchoolPanels} from '../hunt-layout.js';
import {makeFlightMeshSweep} from '../player-clearance.js';
import {recessLk3Entrance} from '../lk3-recess.js';
import {createNearestHit} from '../nearest-hit.js';
import {restoreOralHall} from '../oral-hall.js';
import {repairRC07Fixtures} from '../rc07-fixtures.js';
import {repairStairEntry} from '../stair-entry.js';
import {loadMapScene} from '../tools/check_map_geometry.js';

const read = name => readFileSync(new URL('../' + name, import.meta.url));

test('Solo Hunt on packed RC07: a real closed leaf is inspected, obstructible and passable once clear', async t => {
  const root = 'dist/room-305/';
  const map = JSON.parse(read(root + 'school-map.json'));
  const bytes = Buffer.concat([0, 1].map(i => read('preview-assets/room-305/school.glb.part' + i)));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), map.geometry.sha256);
  const school = await loadMapScene(bytes);
  repairRC07Fixtures(school);
  restoreOralHall(school);
  repairStairEntry(school, map.geometry.sha256);
  const doors = installDoors(school, {extended: true, room305: true});
  recessLk3Entrance(school, doors);
  school.updateMatrixWorld(true);
  const meshes = school.getObjectsByProperty('isMesh', true);
  for (const mesh of meshes) {
    mesh.geometry.boundsTree ??= computeBoundsTree.call(mesh.geometry);
    if (!mesh.isInstancedMesh) mesh.raycast = acceleratedRaycast;
  }
  const arena = readArenaNavigation(JSON.parse(read(root + navigationURL(map))), map, createArenaRaycast(meshes));
  const ray = new Raycaster();
  ray.firstHitOnly = true;
  const hit = createNearestHit(ray, meshes);
  const layout = pickSchoolPanels(findSchoolPanelSites(arena, createArenaRaycast(meshes), makeFlightMeshSweep(meshes, .30)), 0);
  const swings = new DoorSwings();
  const student = arena.first.position.clone().add(new Vector3(0, 1.62, 0));
  let door, approachSide, attempts = 0, denied = 0, status;
  const hunt = createHuntSession({scene: new Scene(), arena, layout, hit, headStart: 0, inspectRouteDoors: true,
    monitor: {root: new Group(), walk() {}, dispose() {}}, onStatus: state => { status = state; },
    openDoor(hinge, position) {
      const side = hinge.parent.worldToLocal(position.clone()).z;
      assert.ok(Math.abs(side) > .3 && Math.abs(side) <= 1.65, 'stop before touching a reachable leaf');
      assert.ok(hinge.userData.roomDoor && Math.abs(hinge.rotation.y) < .08);
      assert.ok(!door || door === hinge);
      door = hinge;
      approachSide = Math.sign(side);
      attempts++;
      swings.setOpen(hinge, true, false, side);
    },
  });
  t.after(() => hunt.dispose());
  const dt = 1 / 30;
  for (let frame = 0; frame < 75 * 30 && !hunt.finished; frame++) {
    const blocked = frame < 24 * 30;
    const before = hunt.monitor.position.clone();
    swings.update(dt, false, () => blocked, undefined, () => denied++);
    hunt.update(dt, dt, student, 1.62, 0);
    assert.ok(before.distanceTo(hunt.monitor.position) <= 4.6 * dt + .001, 'no teleport');
    if (blocked && door) {
      assert.equal(door.rotation.y, 0);
      assert.equal(Math.sign(door.parent.worldToLocal(hunt.monitor.position.clone()).z), approachSide);
      assert.ok(!hunt.capturing);
    }
  }
  assert.equal(denied, 1, 'a barricade stops the normal swing without spamming it');
  assert.equal(attempts, 2, 'a later patrol can retry after the blocker is removed');
  assert.equal(status.result, 'caught', 'the monitor can now see and reach the stationary student');
});
