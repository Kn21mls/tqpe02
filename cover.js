import {Box3, Vector3} from 'three';
import {splitParts} from './doors.js';

const down = new Vector3(0, -1, 0);
const maxSpots = 14;

// G11, free play: a locker or a tall cabinet is a one-person cover with a
// visible handle side. The side facing the player when the level starts wins,
// so the entry point is always reachable without walking through a wall.
export function findCoverSpots({meshes, camera, hit}) {
  const spots = [], seen = new Set();
  const box = new Box3(), size = new Vector3(), centre = new Vector3();
  const normal = new Vector3(), probe = new Vector3();
  for (const mesh of meshes) {
    if (mesh.isInstancedMesh || !mesh.geometry?.index) continue;
    const material = mesh.material?.name ?? '';
    if (!/^locker_door/.test(material) && !/^cabinet_oak/.test(material)) continue;
    for (const part of splitParts(mesh)) {
      box.copy(part.bounds).applyMatrix4(mesh.matrixWorld);
      box.getSize(size);
      box.getCenter(centre);
      if (size.y < .42 || size.y > 2.1) continue;
      const thin = Math.min(size.x, size.z);
      const width = Math.max(size.x, size.z);
      if (thin > .16 || width < .26 || width > .95) continue;
      normal.set(size.x < size.z ? 1 : 0, 0, size.x < size.z ? 0 : 1);
      if (normal.dot(probe.subVectors(camera.position, centre)) < 0) normal.negate();
      probe.copy(centre).addScaledVector(normal, .8);
      probe.y = centre.y + .35;
      const floor = hit(probe, down, 1.4);
      if (!floor || box.min.y - floor.point.y > .75) continue;
      const inside = centre.clone().addScaledVector(normal, -.2);
      inside.y = Math.min(box.max.y - .28, floor.point.y + 1.42);
      if (!Number.isFinite(inside.y)) continue;
      const exit = centre.clone().addScaledVector(normal, .58);
      exit.y = floor.point.y + 1.62;
      const key = `${Math.round(inside.x)}:${Math.round(inside.z)}:${Math.round(inside.y)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      spots.push({
        type: material.startsWith('cabinet') ? 'cabinet' : 'locker',
        inside, exit, yaw: Math.atan2(normal.x, normal.z),
        distance: centre.distanceToSquared(camera.position),
      });
    }
  }
  spots.sort((a, b) => a.distance - b.distance);
  return spots.slice(0, maxSpots);
}

// The player must stand at the exit side and roughly face the cover.
export function nearestCover(spots, position, direction, maxDistance = 1.55) {
  let best = null, bestDistance = Infinity;
  for (const spot of spots) {
    const dx = position.x - spot.exit.x, dz = position.z - spot.exit.z;
    const distance = Math.hypot(dx, dz);
    if (distance > maxDistance || Math.abs(position.y - spot.exit.y) > .9) continue;
    if (direction && (dx * direction.x + dz * direction.z) / (distance || 1) < .25) continue;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = spot;
    }
  }
  return best;
}


// Try the centre of the entrance first, then retreat along its outward normal.
export function clearCoverExit(spot, hit) {
  const outward = new Vector3(Math.sin(spot.yaw), 0, Math.cos(spot.yaw));
  const up = new Vector3(0, 1, 0);
  const probe = new Vector3();
  for (const retreat of [0, .32, .64]) {
    const point = spot.exit.clone().addScaledVector(outward, retreat);
    const floor = hit(probe.copy(point), down, 1.87);
    if (!floor || Math.abs(floor.point.y + 1.62 - point.y) > .25) continue;
    point.y = floor.point.y + 1.62;
    const free = [-.19, 0, .19].every(lateral => {
      probe.set(point.x + outward.z * lateral, floor.point.y + .07, point.z - outward.x * lateral);
      if (hit(probe, up, 1.67)) return false;
      probe.y += .85;
      return !hit(probe, outward, .27) && !hit(probe, outward.clone().negate(), .27);
    });
    if (free) return point;
  }
  return null;
}
