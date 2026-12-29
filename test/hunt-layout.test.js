import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {Group, Raycaster, Scene, Vector3} from 'three';
import {acceleratedRaycast, computeBoundsTree} from 'three-mesh-bvh';
import {navigationURL, readArenaNavigation} from '../arena-navigation.js';
import {installDoors} from '../doors.js';
import {createHuntSession} from '../hunt.js';
import {createArenaRaycast} from '../hunt-arena.js';
import {findSchoolPanelSites, pickSchoolPanels} from '../hunt-layout.js';
import {huntNights} from '../hunt-nights.js';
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
import {loadMapScene} from '../tools/check_map_geometry.js';

const read = name => readFileSync(new URL('../' + name, import.meta.url));
const ids = stations => stations.map(site => site.id).join('/');
const standing = node => node.position.clone().add(new Vector3(0, 1.62, 0));

// Reuse the shipping collision primitives and Solo preparation, not the online authority's door state.
async function solo(rc07) {
  const root = rc07 ? 'dist/room-305/' : 'dist/';
  const map = JSON.parse(read(root + 'school-map.json'));
  const bytes = rc07 ? Buffer.concat([0,1].map(i => read('preview-assets/room-305/school.glb.part' + i)))
    : read(root + map.geometry.url);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), map.geometry.sha256);
  const scene = await loadMapScene(bytes);
  repairStairEntry(scene, map.geometry.sha256);
  if (rc07) {
    clearF2CorridorBlocker(scene);
    applyGroundFloorReview(scene);
    restoreLoungeF2(scene);
    repairRC07Fixtures(scene);
    restoreOralHall(scene);
    closeInfoCenterFascia(scene);
    removeMarkedLoungeLockerBank(scene);
  }
  const doors = installDoors(scene, {extended: true, room305: rc07});
  if (rc07) {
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
  const arena = readArenaNavigation(JSON.parse(read(root + navigationURL(map))), map, cast);
  const ray = new Raycaster();
  ray.firstHitOnly = true;
  return {arena, cast, hit: createNearestHit(ray, meshes), sweep: makeFlightMeshSweep(meshes, .30)};
}

for (const rc07 of [true, false]) {
  test((rc07 ? 'RC07' : 'Legacy') + ' Solo Hunt: 100 reproducible rematches, supported wall sockets, walkable routes', async t => {
    const {arena, cast, hit, sweep} = await solo(rc07);
    const sites = findSchoolPanelSites(arena, cast, sweep);
    const seen = new Set(), pairs = new Set(), checked = new Set();
    function walk(from, target) {
      let metres = 0, steps = 0;
      for (let node = from; node !== target.approach;) {
        assert.ok(++steps < arena.nodes.length);
        const next = target.toward(node);
        assert.ok(node.links.includes(next));
        const d = next.position.clone().sub(node.position);
        assert.ok(Math.abs(d.y) <= .24);
        assert.equal(sweep(standing(node), 1.62, d.x, d.y, d.z), 1);
        metres += d.length();
        node = next;
      }
      return metres;
    }
    let previous;
    for (let seed = 0; seed < 100; seed++) {
      const layout = pickSchoolPanels(sites, seed);
      assert.equal(layout.length, 3);
      const key = ids(layout);
      assert.equal(key, ids(pickSchoolPanels(sites, seed)));
      assert.notEqual(key, previous);
      seen.add(key);
      previous = key;
      const start = arena.first.position;
      const first = layout[0].approach.position.clone().sub(start);
      assert.ok(layout.some(s => s.approach.position.clone().sub(start).dot(first) < 0), 'at least two directions');
      for (const [i, site] of layout.entries()) {
        for (const other of layout.slice(i + 1)) {
          const pair = ids([site, other]);
          if (pairs.has(pair)) continue;
          assert.ok(site.position.distanceTo(other.position) >= 6);
          assert.ok(arena.route(site.approach, other.approach).length >= 16);
          walk(site.approach, other);
          walk(other.approach, site);
          pairs.add(pair);
        }
        if (checked.has(site.id)) continue;
        checked.add(site.id);
        assert.ok(site.mounted);
        const towardWall = new Vector3(-Math.sin(site.yaw), 0, -Math.cos(site.yaw));
        assert.ok(Math.abs(hit(site.position, towardWall, .15)?.distance - .10) < .002);
        const session = createHuntSession({scene: new Scene(), arena, layout, hit, headStart: 0,
          monitor: {root: new Group(), walk() {}, dispose() {}}});
        assert.equal(session.taskAt(standing(site.approach)), i, 'ordinary Solo use ray accepts the approach');
        session.dispose();
        const metres = walk(arena.first, site);
        if (i === 0) assert.ok(metres <= 14);
        assert.equal(site.toward(site.approach).position, site.position, 'the approach points at the panel');
      }
    }
    assert.ok(seen.size >= 5);
    // Off the certified paths the arrow leads back to them, never nowhere.
    const [site] = pickSchoolPanels(sites, 0), certified = sites[0].backtrack;
    let clear = 0, outside = 0;
    for (const node of arena.nodes) {
      let steps = 0, at = node;
      while (!certified.has(at)) {
        const next = site.toward(at);
        if (!next) break;
        assert.ok(at.links.includes(next) && ++steps < arena.nodes.length);
        if (at === node) {
          const d = next.position.clone().sub(at.position);
          outside++;
          if (sweep(standing(at), 1.62, d.x, d.y, d.z) === 1) clear++;
        }
        at = next;
      }
      if (!certified.has(at)) assert.equal(arena.route(node, arena.first).length, 0, 'only cut-off floor has no arrow');
    }
    assert.ok(outside > 0);
    t.diagnostic(`${clear} of ${outside} steps back to a path are wide enough for the whole body`);
    t.diagnostic(`${sites.length} valid sockets, ${checked.size} used, ${seen.size} distinct sets across 100 seeds`);
  });
}

test('Solo Hunt never silently turns fewer than three connected approaches into an easier round', () => {
  assert.throws(() => pickSchoolPanels([], 0), {code: 'HUNT_NO_LAYOUT'});
  const site = {position:new Vector3(), approach:{links:[]}};
  assert.throws(() => pickSchoolPanels([site,site,site], 0), {code: 'HUNT_NO_LAYOUT'});
});

test('every night of the solo Hunt hangs its own panels, all reachable and usable', async () => {
  const {arena, cast, hit, sweep} = await solo(true);
  const places = new Set();
  for (const [night, {grid, panels}] of huntNights.entries()) {
    const sites = findSchoolPanelSites(arena, cast, sweep, grid);
    for (let seed = 0; seed < 100; seed += 9) {
      const layout = pickSchoolPanels(sites, seed, panels);
      assert.equal(layout.length, panels, 'night ' + (night + 1) + ', seed ' + seed);
      for (const [i, site] of layout.entries()) {
        places.add(site.position.toArray().map(v => v.toFixed(1)).join());
        for (const other of layout.slice(i + 1)) assert.ok(site.position.distanceTo(other.position) >= 6);
        // The arrows lead from the start to every panel.
        let node = arena.first, steps = 0;
        while (node !== site.approach) { node = site.toward(node); assert.ok(node && ++steps < arena.nodes.length); }
      }
      if (seed) continue;
      const session = createHuntSession({scene: new Scene(), arena, layout, hit, headStart: 0, night: huntNights[night],
        monitor: {root: new Group(), walk() {}, dispose() {}}});
      for (const [i, site] of layout.entries()) assert.equal(session.taskAt(standing(site.approach)), i);
      session.dispose();
    }
  }
  assert.ok(places.size >= 40, 'different walls: ' + places.size);
});
