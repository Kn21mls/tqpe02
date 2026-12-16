import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {readArenaMap, buildAuthorityNavigation, describeSchool} from './export_arena_collision.js';
import {loadMapCollision} from './check_map_geometry.js';
import {fitLegacyDoors} from './legacy-room-doors.js';
import {createArenaRaycast, createClearStep} from '../hunt-arena.js';
import {buildZoneArena} from './arena-zones.js';
import {readArenaNavigation, makeArenaNavigation} from '../arena-navigation.js';
import {createArenaRoomRules} from '../room-arena.js';
import {createSchoolOperatorsRoomRules} from '../room-operators-school.js';
const up = new Vector3(0, 1, 0), down = up.clone().negate();
const modes = [['operators', 'wait'], ['operators', 'filming'], ['hunt', 'round'], ['seek', 'round'], ['chaos', 'round']];
const pose = p => [p.x, p.y, p.z, 0].map(v => Math.round(v * 1000) / 1000);

function roomFixture(rules, phase, start) {
  const game = rules.create();
  const player = {id: 'p', pose: pose(start), poseAt: 0, socket: {}};
  game.phase = phase;
  game.ready?.add(player.id);
  const room = {game, players: new Map([[player.id, player]])};
  const advance = (p, dt = 180) => {
    const next = pose(p);
    if (!rules.acceptPose(room, player, next, player.poseAt + dt, {pitch: 0})) return false;
    player.poseAt += dt;
    player.pose = next;
    return true;
  };
  return {room, player, advance};
}

// Reconstruct the 21 boundary cells on each profile, then remove candidates
// with an actual wall, excessive step, or insufficient capsule clearance.
function edgeProbes(base, hit) {
  const clear = createClearStep(hit);
  const probes = [];
  const edges = base.nodes.filter(n => Math.max(Math.abs(n.x), Math.abs(n.z)) === 44);
  assert.equal(edges.length, 21);
  for (const {x, z, position} of edges) {
    const start = position.clone();
    const probe = start.clone().add(new Vector3(Math.abs(x) === 44 ? Math.sign(x) * .5 : 0, .3,
      Math.abs(z) === 44 ? Math.sign(z) * .5 : 0));
    const p = hit(probe, down, 1.3)?.point;
    if (!p || Math.abs(start.y - p.y) > .2 || !clear(start, p) ||
        hit(p.clone().addScaledVector(up, .06), up, 1.62)) continue;
    if ([[1,0],[0,1],[-1,0],[0,-1]].some(([a,b]) =>
      hit(p.clone().addScaledVector(up, 1.17), new Vector3(a, 0, b), .29))) continue;
    probes.push([start, p]);
  }
  return probes;
}

for (const rc07 of [true, false]) {
  const {map, bytes} = await readArenaMap(rc07);
  const {meshes, doors, sourceMeshes, hit: fullHit} = await loadMapCollision(bytes, {extended: true, room305: rc07, rc07});
  const hit = createArenaRaycast(meshes);
  const base = buildAuthorityNavigation(map, {meshes, doors}, rc07).arena;
  const interactions = fitLegacyDoors(map, describeSchool({meshes, doors, sourceMeshes, hit: fullHit}), doors);
  const arena = buildZoneArena(map, base, meshes, doors);
  const sidecar = makeArenaNavigation(map, arena, arena.first.position);
  const client = readArenaNavigation(sidecar, map, hit);
  assert.deepEqual(client.hunterStart.position.toArray(), base.hunterStart.position.toArray());
  assert.deepEqual(client.taskNodes.map(n => n.position.toArray()), base.taskNodes.map(n => n.position.toArray()));
  const probes = edgeProbes(base, hit);
  assert.equal(probes.length, rc07 ? 18 : 17);
  let pairs = 0;
  for (const [mode, phase] of modes) {
    const rules = graph => mode === 'operators' ? createSchoolOperatorsRoomRules({arena: graph, hit, interactions}) :
      createArenaRoomRules(mode, graph, hit, interactions);
    const original = rules(base), candidate = rules(arena);
    for (const [start, p] of probes) {
      assert.equal(roomFixture(original, phase, start).advance(p), false);
      assert.equal(client.contains(p.x, p.z, p.y), true);
      const {advance} = roomFixture(candidate, phase, start);
      assert.equal(advance(p), true, mode + ' ' + phase + ' outbound');
      assert.equal(advance(start), true, mode + ' ' + phase + ' return');
      assert.equal(advance(p.clone().addScaledVector(up, 4)), false, 'no floor skipping');
      pairs++;
    }
  }
  const desks = interactions.covers.filter(c => c.prop).map(c => new Vector3().fromArray(c.entry).addScaledVector(down, 1.62));
  const near = graph => desks.filter(p => p.distanceTo(graph.nearestNode(p).position) < 1.5).length;
  console.log({rc07, pairs, nodes: arena.nodes.length, desks: [near(base), near(arena), desks.length]});

  assert.equal(near(base), 0);
  assert.ok(near(arena) > 0);
  const targets = rc07 ? [...map.spawns, map.operatorsReview.entry, ...map.operatorsReview.seats] : map.spawns;
  // Raw distances are graph coverage, not proof of walking, a reliable
  // hiding slot, reachable chairs or a successful Operators screening.
  const offsets = targets.map(marker => {
    const floor = new Vector3().fromArray(marker.position).addScaledVector(down, marker.pose ? .45 : 1.62);
    return [marker.id, +floor.distanceTo(arena.nearestNode(floor).position).toFixed(3)];
  });
  console.log('Potential graph only (m):', Object.fromEntries(offsets));
}
