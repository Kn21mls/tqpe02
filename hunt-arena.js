import {Vector3} from 'three';

// Walkable grid of the open part of the school, shared by every arena mode (Hunt, Chaos, Hide and Seek)
// and the solo Hunt. Cells are 0.65 m so the grid fits through doorways; steps may climb stairs.
// The full grid is baked offline (tools/export_arena_collision.js) into dist/school-arena.json for
// the browser and internet/assets/arena.bin.gz for the room server.
export const arenaTile = .65;
const down = new Vector3(0, -1, 0);
const up = new Vector3(0, 1, 0);
const neighbours = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const columnKey = (x, z) => x + ',' + z;
const wallMaterial = /wall|column|plaster|concrete|brick|gypsum|granite/i;

// Point-in-arena test for movement and pose checks: a nearby cell on the same floor (±0.54 m).
export function createArenaBoundary(start, columns, tile = arenaTile) {
  return (x, z, y) => {
    const gridX = (x - start.x) / tile, gridZ = (z - start.z) / tile;
    for (let i = Math.floor(gridX); i <= Math.ceil(gridX); i++) {
      for (let j = Math.floor(gridZ); j <= Math.ceil(gridZ); j++) {
        for (const node of columns.get(columnKey(i, j)) ?? []) {
          if (Math.abs(node.position.y - y) <= .54 && Math.hypot(x - node.position.x, z - node.position.z) < tile * .82) return true;
        }
      }
    }
    return false;
  };
}

export function columnsOf(nodes) {
  const columns = new Map();
  for (const node of nodes) {
    const key = columnKey(node.x, node.z);
    (columns.get(key) ?? columns.set(key, []).get(key)).push(node);
  }
  return columns;
}

// Shortest route over the grid (breadth-first; all steps cost the same).
export function routeBetween(from, to) {
  if (from === to) return [];
  const queue = [from], parent = new Map([[from, null]]);
  for (const current of queue) {
    for (const next of current.links) {
      if (!parent.has(next)) {
        queue.push(next);
        parent.set(next, current);
      }
    }
    if (parent.has(to)) {
      const result = [];
      for (let node = to; node !== from; node = parent.get(node)) result.push(node);
      return result.reverse();
    }
  }
  return [];
}

export function nearestOf(nodes, position, fallback = nodes[0]) {
  let nearest = fallback, smallest = Infinity;
  for (const node of nodes) {
    const dx = node.position.x - position.x, dy = (node.position.y - position.y) * 3, dz = node.position.z - position.z;
    const distance = dx * dx + dy * dy + dz * dz;
    if (distance < smallest) {
      nearest = node;
      smallest = distance;
    }
  }
  return nearest;
}

// A straight, level, unobstructed step for the AI's last metres to the player.
export function createClearStep(hit) {
  const probe = new Vector3(), direction = new Vector3();
  return function clearStep(from, to) {
    if (Math.abs(from.y - to.y) > .28) return false;
    const length = direction.set(to.x - from.x, 0, to.z - from.z).length();
    if (length < .001) return true;
    direction.divideScalar(length);
    for (const height of [.37, 1.22]) {
      probe.copy(from).y += height;
      if (hit(probe, direction, length + .22)) return false;
      probe.copy(to).y += height;
      direction.negate();
      const blocked = hit(probe, direction, length + .22);
      direction.negate();
      if (blocked) return false;
    }
    return true;
  };
}

/**
 * Walk the grid from `start` (a floor point).
 * options.zone(position, node) → false keeps a walkable cell out of the arena; the step across becomes a wall.
 * options.maxNodes caps the walk; options.walkOnly returns just the cells; options.hunterDepth picks the monitor's start that many steps away,
 * preferring cells on options.hunterFloor (y ≥ that height) when given.
 */
export function buildHuntArena(start, hit, options = {}) {
  const tile = options.tile ?? arenaTile;
  const zone = options.zone ?? (() => true);
  const maxNodes = options.maxNodes ?? 60000;
  const clearance = options.clearance ?? .12;
  const probe = new Vector3(), direction = new Vector3();
  const columns = new Map();
  const borders = [];

  function existing(x, z, y) {
    return columns.get(columnKey(x, z))?.find(node => Math.abs(node.position.y - y) < .45) ?? null;
  }

  // Floor within ±0.9 m of the walker's height, with head room and a little clearance from walls.
  function sample(x, z, y) {
    probe.set(start.x + x * tile, y + .9, start.z + z * tile);
    const floor = hit(probe, down, 1.9);
    if (!floor) return null;
    const position = floor.point.clone();
    probe.copy(position).y += .07;
    if (hit(probe, up, 1.54)) return null;
    probe.y += 1.03;
    if (neighbours.some(([dx, dz]) => hit(probe, direction.set(dx, 0, dz), clearance))) return null;
    return position;
  }

  // Four sub-steps: each must find floor within 0.45 m of the last (stair treads are ~0.15 m) and
  // sloped rays at knee and head height between consecutive floor points must be free.
  function step(a, b) {
    let px = a.x, py = a.y, pz = a.z;
    for (let i = 1; i <= 4; i++) {
      const t = i / 4;
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      probe.set(x, Math.max(py, b.y) + .9, z);
      const floor = hit(probe, down, 1.9);
      if (!floor || Math.abs(floor.point.y - py) > .45) return false;
      for (const height of [.5, 1.3]) {
        probe.set(px, py + height, pz);
        direction.set(x - px, floor.point.y - py, z - pz);
        const length = direction.length();
        direction.divideScalar(length);
        // A short overshoot only: a radiator just past the cell must not cut the corridor.
        if (hit(probe, direction, length + .05)) return false;
      }
      px = x; py = floor.point.y; pz = z;
    }
    return Math.abs(py - b.y) < .2;
  }

  const firstPosition = sample(0, 0, start.y);
  if (!firstPosition) throw new Error('Hunt map has no playable starting point');
  const first = {x: 0, z: 0, position: firstPosition, links: []};
  columns.set(columnKey(0, 0), [first]);
  const nodes = [first];
  const depth = new Map([[first, 0]]);
  for (const node of nodes) {
    if (nodes.length >= maxNodes) break;
    for (const [dx, dz] of neighbours) {
      const x = node.x + dx, z = node.z + dz;
      const position = sample(x, z, node.position.y);
      if (!position || Math.abs(position.y - node.position.y) > .9) continue;
      let next = existing(x, z, position.y);
      if (!next) {
        if (!step(node.position, position)) continue;
        if (!zone(position, node)) {
          borders.push([node, position]);
          continue;
        }
        next = {x, z, position, links: []};
        (columns.get(columnKey(x, z)) ?? columns.set(columnKey(x, z), []).get(columnKey(x, z))).push(next);
        depth.set(next, depth.get(node) + 1);
        nodes.push(next);
      } else if (!step(node.position, next.position)) continue;
      if (!node.links.includes(next)) node.links.push(next);
      if (!next.links.includes(node)) next.links.push(node);
    }
  }

  // A plain walk (options.walkOnly) skips the monitor's start, the panel sites and the walls.
  if (options.walkOnly) return assembleArena({tile, origin: start, nodes, hunterStart: first, sites: [], walls: [], starts: []}, null);
  const hunterDepth = options.hunterDepth;
  let hunterStart = nodes.at(-1);
  if (hunterDepth) {
    const floor = options.hunterFloor ?? -Infinity;
    const candidates = nodes.filter(node => node.position.y >= floor);
    hunterStart = (candidates.length ? candidates : nodes)
      .reduce((best, node) => Math.abs(depth.get(node) - hunterDepth) < Math.abs(depth.get(best) - hunterDepth) ? node : best);
  }
  if (depth.get(hunterStart) < 7) throw new Error('Hunt map has no connected route for the Hall Monitor');

  const sites = panelSites(nodes, hit, options);
  if (sites.length < 3) throw new Error('Hunt map has fewer than three panel sites');
  return assembleArena({tile, origin: start, nodes, hunterStart, sites, walls: borderWalls(borders, hit),
    starts: spacedStarts(nodes)}, hit);
}

// Up to twelve spawn cells on the first cell's floor, in walking order, at least 1.6 m apart.
function spacedStarts(nodes, count = 12) {
  const first = nodes[0], starts = [];
  for (const node of nodes) {
    if (Math.abs(node.position.y - first.position.y) > .3) continue;
    if (starts.every(other => other.position.distanceTo(node.position) >= 1.6)) starts.push(node);
    if (starts.length === count) break;
  }
  return starts;
}

// Shared by the offline walk and the baked arena: point tests, nearest cell and routes.
export function assembleArena({tile, origin, nodes, hunterStart, sites, walls, starts}, hit) {
  const columns = columnsOf(nodes);
  return {
    tile, origin: origin.clone(), nodes, first: nodes[0], hunterStart, sites, walls, starts,
    contains: createArenaBoundary(origin, columns, tile),
    clearStep: hit ? createClearStep(hit) : null,
    nearestNode: createNearest(origin, columns, tile, nodes),
    route: routeBetween,
    // Older callers read taskNodes: the first three sites.
    get taskNodes() { return sites.slice(0, 3); },
  };
}

// Nearest cell by the grid first (rings up to ~4 m), then every cell.
function createNearest(origin, columns, tile, nodes) {
  return position => {
    const gridX = Math.round((position.x - origin.x) / tile), gridZ = Math.round((position.z - origin.z) / tile);
    const candidates = [];
    for (let ring = 0; ring <= 6 && !candidates.length; ring++) {
      for (let i = gridX - ring; i <= gridX + ring; i++) {
        for (let j = gridZ - ring; j <= gridZ + ring; j++) {
          if (Math.max(Math.abs(i - gridX), Math.abs(j - gridZ)) !== ring) continue;
          for (const node of columns.get(columnKey(i, j)) ?? []) if (Math.abs(node.position.y - position.y) < 1.6) candidates.push(node);
        }
      }
    }
    return nearestOf(candidates.length ? candidates : nodes, position, nodes[0]);
  };
}

// Compact form for dist/school-arena.json and the room server: cells as [x, z, y mm, link mask],
// sites as [x, y, z mm, yaw mrad], walls as [x, y, z mm, yaw mrad, height mm].
const mm = value => Math.round(value * 1000) || 0;   // no -0: JSON writes it as 0
export function packArena(arena) {
  const index = new Map(arena.nodes.map((node, i) => [node, i]));
  const cells = [];
  for (const node of arena.nodes) {
    let mask = 0;
    neighbours.forEach(([dx, dz], bit) => {
      if (node.links.some(other => other.x === node.x + dx && other.z === node.z + dz)) mask |= 1 << bit;
    });
    cells.push(node.x, node.z, mm(node.position.y), mask);
  }
  const packed = {
    format: 2, tile: arena.tile, origin: arena.origin.toArray(), cells,
    hunter: index.get(arena.hunterStart), starts: arena.starts.map(node => index.get(node)),
    sites: arena.sites.flatMap(site => [...site.position.toArray().map(mm), mm(site.yaw)]),
    walls: arena.walls.flatMap(wall => [mm(wall.x), mm(wall.y), mm(wall.z), mm(wall.yaw), mm(wall.height)]),
  };
  // Links come back from the mask as the neighbour column's closest cell; make sure that is exact.
  const copy = unpackArena(packed);
  copy.nodes.forEach((node, i) => {
    const expected = arena.nodes[i].links.map(other => index.get(other)).sort((a, b) => a - b);
    const actual = node.links.map(other => copy.nodes.indexOf(other)).sort((a, b) => a - b);
    if (String(expected) !== String(actual)) throw new Error('Arena links do not survive packing at cell ' + i);
  });
  return packed;
}

export function unpackArena(packed, hit) {
  if (packed?.format !== 2 || !Array.isArray(packed.cells) || packed.cells.length % 4) throw new Error('Invalid arena data');
  const tile = packed.tile, origin = new Vector3().fromArray(packed.origin);
  const nodes = [];
  for (let i = 0; i < packed.cells.length; i += 4) {
    const [x, z, y, mask] = packed.cells.slice(i, i + 4);
    nodes.push({x, z, mask, position: new Vector3(origin.x + x * tile, y / 1000, origin.z + z * tile), links: []});
  }
  const columns = columnsOf(nodes);
  for (const node of nodes) {
    neighbours.forEach(([dx, dz], bit) => {
      if (!(node.mask & 1 << bit)) return;
      const column = columns.get(columnKey(node.x + dx, node.z + dz)) ?? [];
      const next = column.reduce((best, other) => !best ||
        Math.abs(other.position.y - node.position.y) < Math.abs(best.position.y - node.position.y) ? other : best, null);
      if (next) node.links.push(next);
    });
    delete node.mask;
  }
  const sites = [];
  for (let i = 0; i < packed.sites.length; i += 4) {
    const [x, y, z, yaw] = packed.sites.slice(i, i + 4);
    sites.push({position: new Vector3(x / 1000, y / 1000, z / 1000), yaw: yaw / 1000, mounted: true});
  }
  const walls = [];
  for (let i = 0; i < packed.walls.length; i += 5) {
    const [x, y, z, yaw, height] = packed.walls.slice(i, i + 5).map(value => value / 1000);
    walls.push({x, y, z, yaw, height});
  }
  return assembleArena({tile, origin, nodes, hunterStart: nodes[packed.hunter], sites, walls,
    starts: packed.starts.map(index => nodes[index])}, hit);
}

// Panels for one round, by site index. Sites cluster around an anchor (a random site, or the
// given point) so a round stays within a short run; they keep `spacing` apart when they can.
export function pickPanelSites(sites, count, random = Math.random, {anchor, radius = 40, spacing = 9} = {}) {
  if (!sites.length) return [];
  const centre = anchor ?? sites[Math.floor(random() * sites.length)].position;
  const order = sites.map((site, index) => index).sort((a, b) =>
    sites[a].position.distanceToSquared(centre) - sites[b].position.distanceToSquared(centre));
  const near = order.filter(index => sites[index].position.distanceTo(centre) <= radius);
  for (let i = near.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [near[i], near[j]] = [near[j], near[i]];
  }
  const picked = [];
  for (const index of near) {
    if (picked.length === count) break;
    if (picked.every(other => sites[other].position.distanceTo(sites[index].position) >= spacing)) picked.push(index);
  }
  for (const index of order) {
    if (picked.length === count) break;
    if (!picked.includes(index)) picked.push(index);
  }
  return picked.sort((a, b) => a - b);
}

// Flat wall spots next to walkable cells, at panel height, facing back into the cell. Spread out
// greedily (farthest first) so a pool of ~48 covers every floor of the open zone.
export function panelSites(nodes, hit, {siteSpacing = 7, maxSites = 48, skipSite = () => false} = {}) {
  const centre = new Vector3(), direction = new Vector3(), tangent = new Vector3(), edge = new Vector3();
  const candidates = [];
  for (const node of nodes) {
    // Every other cell on a checkerboard is plenty: candidates along a wall stay 1.3 m apart.
    if ((node.x + node.z) & 1) continue;
    centre.copy(node.position).y += 1.25;
    for (const [dx, dz] of neighbours) {
      direction.set(dx, 0, dz);
      const face = hit(centre, direction, 1.0);
      if (!face || face.distance < .3 || !wallMaterial.test(face.object?.material?.name ?? '')) continue;
      tangent.set(dz * .24, 0, -dx * .24);
      const flat = [[0, .25, 0], [0, -.25, 0], [tangent.x, 0, tangent.z], [-tangent.x, 0, -tangent.z]].every(([ox, oy, oz]) => {
        edge.set(centre.x + ox, centre.y + oy, centre.z + oz);
        const point = hit(edge, direction, face.distance + .07);
        return point && Math.abs(point.distance - face.distance) < .07;
      });
      if (!flat) continue;
      const position = face.point.clone().addScaledVector(direction, -.083);
      if (skipSite(position, node)) continue;
      candidates.push({position, yaw: Math.atan2(-dx, -dz), mounted: true, node});
      break;
    }
  }
  if (!candidates.length) return [];
  const chosen = [candidates[0]];
  const gap = candidates.map(site => site.position.distanceTo(chosen[0].position));
  while (chosen.length < maxSites) {
    let best = -1, far = siteSpacing;
    for (let i = 0; i < candidates.length; i++) if (gap[i] >= far) { far = gap[i]; best = i; }
    if (best < 0) break;
    chosen.push(candidates[best]);
    for (let i = 0; i < candidates.length; i++) gap[i] = Math.min(gap[i], candidates[i].position.distanceTo(candidates[best].position));
  }
  return chosen;
}

// A wall piece as a box: 8 corners (bottom four, then top four; along -/+, across -/+).
// Shared by the room server's collision and the browser's visible walls.
export const wallThickness = .06;
export function wallCorners(wall, tile = arenaTile) {
  const along = new Vector3(Math.cos(wall.yaw), 0, -Math.sin(wall.yaw)), across = new Vector3(Math.sin(wall.yaw), 0, Math.cos(wall.yaw));
  const half = (tile + wallThickness) / 2, depth = wallThickness / 2;
  return [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map(([a, b, h]) =>
    new Vector3(wall.x, wall.y - .05 + h * (wall.height + .05), wall.z).addScaledVector(along, a * half).addScaledVector(across, b * depth));
}
// Outward quads of that box (counter-clockwise from outside) and the axis their texture runs along.
export const wallQuads = [
  {corners: [0, 4, 5, 1], axis: 'along'}, {corners: [3, 2, 6, 7], axis: 'along'},
  {corners: [0, 3, 7, 4], axis: 'across'}, {corners: [1, 5, 6, 2], axis: 'across'},
  {corners: [4, 7, 6, 5], axis: 'along'}, {corners: [0, 1, 2, 3], axis: 'along'},
];

// One wall piece per grid step that leaves the zone: centred on the step, across it, floor to ceiling.
function borderWalls(borders, hit) {
  const walls = [], seen = new Set(), probe = new Vector3();
  for (const [node, outside] of borders) {
    const x = (node.position.x + outside.x) / 2, z = (node.position.z + outside.z) / 2;
    const key = Math.round(x * 20) + ',' + Math.round(z * 20) + ',' + Math.round(node.position.y * 2);
    if (seen.has(key)) continue;
    seen.add(key);
    const y = Math.min(node.position.y, outside.y);
    probe.set(x, Math.max(node.position.y, outside.y) + .1, z);
    const ceiling = hit(probe, up, 6)?.distance ?? 3;
    walls.push({x, y, z, yaw: Math.atan2(outside.x - node.position.x, outside.z - node.position.z),
      height: Math.min(4.2, Math.max(2.4, ceiling + Math.abs(node.position.y - outside.y) + .1))});
  }
  return walls;
}
