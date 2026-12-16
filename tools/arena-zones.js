import {Vector3} from 'three';
import {roomDoorKeys} from '../doors.js';
import {buildHuntArena, createArenaRaycast} from '../hunt-arena.js';
import {currentRoomMap} from '../room-map-version.js';

const legacy = '6dc2485afc940c8196c0ac0f2bd20d9c53619b3246771721ca3e0ecee63f19d6';
// Artistic playfield only. Never infer a playable zone from scene bounds,
// visibility, requests from a peer or proximity to an arbitrary spawn.
const surfaces = new Map([
  ['gallery', ['floor_f1', 'floor_f2', '85 · Керамика • швы и глазурь', 'tactile_yellow2', 'granite_tile_light', 'granite_tile_dark']],
  ['study', ['room_class', 'room_it', 'room_lab', 'NiS • InfoCenter terrazzo']],
  ['stairs', ['stair', 'stair_strip', 'stair_groove', 'V74 • Нержавеющие окантовки']],
  ['upper', ['f3_lino_light', 'f3_tile_blue', 'room_305_floor']],
].flatMap(([zone, names]) => names.map(name => [name, zone])));

export function surfaceZone(floor) {
  return surfaces.get(floor?.object?.material?.name);
}

// A door threshold can carry a crossing, but not grow a new zone on top of
// steel furniture. Its low sill stays bounded by two accepted floor cells.
const supported = floor => surfaceZone(floor) || floor?.object?.material?.name === 'steel_satin';

export function buildZoneArena(map, base, meshes, doors) {
  if (map.version !== currentRoomMap && map.version !== legacy) throw Error('Unknown zone geometry');
  // Only the dynamic meshes bound to a real, server-addressable door can
  // potentially swing away. Keep frames, unknown leaves and static shells.
  const leaves = new Set(), thresholds = [];
  for (const hinge of roomDoorKeys(doors).values()) {
    const bounds = hinge.userData.leafBounds;
    if (!bounds) continue;
    hinge.traverse(child => leaves.add(child));
    thresholds.push(hinge.localToWorld(bounds.getCenter(new Vector3())));
  }
  // A right-angle detour on the .5 m grid can put a step in the frame
  // of an oblique doorway. Only try the extra edge near a bound leaf on
  // this storey. No new floor, passage width or collision exemption.
  const nearThreshold = p => thresholds.some(c => Math.abs(c.y - p.y - 1) < .34 &&
    (p.x - c.x) ** 2 + (p.z - c.z) ** 2 < 1.15 ** 2);
  const floorHit = createArenaRaycast(meshes.filter(mesh => !leaves.has(mesh)));
  const arena = buildHuntArena(base.first.position, floorHit, {
    base, allowed: surfaceZone, supported,
    // Skewed upper-floor doorways need a swept diagonal rather than two
    // rectangular corner cuts. Existing bidirectional step checks still apply.
    diagonal: (a, b) => Math.min(a.y, b.y) > base.first.position.y + 1 || nearThreshold(a) || nearThreshold(b),
  });
  arena.zoneStep = createZoneStep(arena, base, floorHit);
  return arena;
}

// A long accepted packet cannot skip a gap, leave the admitted network
// floor, then land on a valid cell again. This support test complements
// (never replaces) the live closed/open leaf and movement speed tests.
export function createZoneStep(arena, base, hit) {
  const probe = new Vector3(), down = new Vector3(0, -1, 0);
  return function zoneStep([x, y, z], [tx, ty, tz], floorY) {
    const distance = Math.hypot(tx - x, tz - z);
    if (!Number.isFinite(distance) || distance > 4.3 || ty - floorY > 1.15 ||
        ty < floorY - .28 || !arena.contains(tx, tz, floorY)) return false;
    const initial = hit(probe.set(x, y + .28, z), down, 1.45);
    if (!initial) return false;
    let height = initial.point.y;
    const steps = Math.max(1, Math.ceil(distance / .15));
    for (let i = 1; i <= steps; i++) {
      const px = x + (tx - x) * i / steps, pz = z + (tz - z) * i / steps;
      const floor = hit(probe.set(px, height + .282, pz), down, .564);
      if (!floor) return false;
      height = floor.point.y;
      if (!arena.contains(px, pz, height) || (!supported(floor) && !base.contains(px, pz, height))) return false;
    }
    return Math.abs(height - floorY) < .03;
  };
}
