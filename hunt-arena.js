import {Vector3} from 'three';

const tile = 1.3;
const range = 12;
const down = new Vector3(0, -1, 0);
const up = new Vector3(0, 1, 0);
const neighbours = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const cellKey = (x, z) => x + ',' + z;

export function createArenaBoundary(start, cells) {
  return (x, z, y) => {
    const gridX = (x - start.x) / tile, gridZ = (z - start.z) / tile;
    for (let i = Math.floor(gridX); i <= Math.ceil(gridX); i++) {
      for (let j = Math.floor(gridZ); j <= Math.ceil(gridZ); j++) {
        const node = cells.get(cellKey(i, j));
        if (node && Math.abs(node.position.y - y) <= .54 &&
          Math.hypot(x - node.position.x, z - node.position.z) < tile * .82) return true;
      }
    }
    return false;
  };
}

// The manifest's stable spawn ID anchors both collision exporters and clients.
export function buildSchoolHuntArena(map, hit) {
  const spawn = map.spawns.find(item => item.id === map.defaultSpawnId);
  if (!spawn) throw new Error('Missing arena spawn: ' + map.defaultSpawnId);
  const floor = hit(new Vector3().fromArray(spawn.position), down, 2.5);
  if (!floor) throw new Error('No collision floor below arena spawn: ' + spawn.id);
  const origin = floor.point.clone();
  return {origin, arena: buildHuntArena(origin, hit)};
}

export function buildHuntArena(start, hit) {
  const cells = new Map();
  const checked = new Map();
  const probe = new Vector3();
  const direction = new Vector3();

  function clearStep(from, to) {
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
  }

  function sample(x, z) {
    const key = cellKey(x, z);
    if (checked.has(key)) return checked.get(key);
    probe.set(start.x + x * tile, start.y + .32, start.z + z * tile);
    const floor = hit(probe, down, .74);
    const position = floor?.point.clone();
    let node = null;
    if (position) {
      probe.copy(position).y += .07;
      if (!hit(probe, up, 1.54)) {
        probe.y += 1.10;
        const blocked = neighbours.some(([dx, dz]) => hit(probe, direction.set(dx, 0, dz), .29));
        if (!blocked) node = {x, z, position, links: []};
      }
    }
    checked.set(key, node);
    return node;
  }

  const first = sample(0, 0);
  if (!first) throw new Error('Hunt map has no playable starting point');
  cells.set(cellKey(0, 0), first);
  const nodes = [first];
  const depth = new Map([[first, 0]]);
  for (const node of nodes) {
    for (const [dx, dz] of neighbours) {
      const x = node.x + dx, z = node.z + dz;
      if (Math.max(Math.abs(x), Math.abs(z)) > range) continue;
      const adjacent = sample(x, z);
      if (!adjacent || !clearStep(node.position, adjacent.position)) continue;
      node.links.push(adjacent);
      const key = cellKey(x, z);
      if (!cells.has(key)) {
        depth.set(adjacent, depth.get(node) + 1);
        cells.set(key, adjacent);
        nodes.push(adjacent);
      }
    }
  }

  const hunterStart = nodes.at(-1);
  const taskNodes = [];
  // Spread the checkpoints around the arena, away from the player and hunter spawn.
  // The first three keep their old depths; five more let larger rooms get up to eight panels
  // (rules in hunt-rules.js). A crowded map may offer fewer, but never fewer than three.
  for (const targetDepth of [4, 7, 10, 5, 8, 11, 6, 9]) {
    const candidates = nodes.filter(node => depth.get(node) >= 3 &&
      node.position.distanceToSquared(hunterStart.position) >= 16 &&
      taskNodes.every(task => node.position.distanceToSquared(task.position) >= 16)
    ).sort((a, b) => Math.abs(depth.get(a) - targetDepth) - Math.abs(depth.get(b) - targetDepth));
    if (candidates[0]) taskNodes.push(candidates[0]);
  }
  if (depth.get(hunterStart) < 7 || taskNodes.length < 3) {
    throw new Error('Hunt map has no connected route for three checkpoints');
  }

  const contains = createArenaBoundary(start, cells);

  function nearestNode(position) {
    let nearest = first, smallest = Infinity;
    for (const node of nodes) {
      const distance = node.position.distanceToSquared(position);
      if (distance < smallest) {
        nearest = node;
        smallest = distance;
      }
    }
    return nearest;
  }

  function route(from, to) {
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

  return {nodes, first, hunterStart, taskNodes, contains, nearestNode, route, clearStep};
}
