import {Vector3} from 'three';
import {floorKind} from './school-floors.js';

export const acousticProbeInterval = 500;
const wallVectors = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]
  .map(direction => new Vector3(...direction));
const above = new Vector3(0, 1, 0), below = new Vector3(0, -1, 0);
const getMaterial = contact => {
  const material = contact?.object?.material;
  return (Array.isArray(material) ? material[contact.face?.materialIndex] : material)?.name ?? '';
};

function acousticFloor(first, next) {
  // The court markings share a material with raised fixtures. Only accept
  // paint within 1 cm of a known playing surface on this same downward ray.
  // The gym of v108 has a new painted cover over the whole old surface.
  const cover = getMaterial(first).startsWith('краска 108 · ');
  if (getMaterial(first) !== 'court_white' && !cover || !next) return first;
  const gap = next.distance - first.distance;
  const base = getMaterial(next);
  return gap > 0 && gap <= (cover ? .03 : .01) &&
    (base === 'V15 • спортивное покрытие' || base === 'V15 • синяя разметка') ? next : first;
}

// Authored floor materials survive exports, but the hall/corridor decision is
// geometric. Never assume a room from hard-coded coordinates or passable doors.
export function schoolAcousticZone(position, eye, cast) {
  const ground = cast(position, below, Math.max(.5, Math.min(2.25, eye + .35)), acousticFloor);
  if (!ground) return 'open';
  const material = getMaterial(ground);
  if (/^courtyard$|^grass|^exterior/i.test(material)) return 'open';
  if (/^V15\s*[•·]|спортивное покрытие|спортзала/i.test(material)) return 'gym';
  if (/^stair(?:$|_)/i.test(material)) return 'stairs';
  if (/^room_/i.test(material)) return 'room';
  const ceiling = cast(position, above, 8.5);
  const height = ceiling?.distance ?? Infinity;
  let walls = 0, open = 0, stairs = 0;
  for (const direction of wallVectors) {
    const side = cast(position, direction, 7.6);
    if (/^wall_stair(?:$|_)/i.test(getMaterial(side))) stairs++;
    if (!side) open++;
    else if (side.distance < 3.8) walls++;
  }
  if (stairs >= 2) return 'stairs';
  if (ceiling && ((getMaterial(ceiling) === 'plenum' && open >= 2) || height > 3.9)) return 'atrium';
  if (!ceiling) return walls >= 3 ? 'room' : 'open';
  if ((open && walls >= 1) || /^floor_f[1-3]$/i.test(floorKind(material))) return 'corridor';
  return walls >= 3 ? 'room' : 'open';
}

// Two samples in a new profile prevent a door leaf or one ray grazing a
// stair nosing from pumping. The first sample is immediate after spawn.
export function createAcousticZoneTracker() {
  let active, candidate;
  return {
    update(next) {
      if (!active || candidate === next) active = next;
      candidate = next;
      return active;
    },
    clear() { active = undefined; candidate = undefined; },
  };
}
