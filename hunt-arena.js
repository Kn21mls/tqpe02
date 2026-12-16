import {Box3, Raycaster, Vector3} from 'three';

export const arenaTile = .5;
// Version 1 static browser and Worker profiles keep their historical envelope.
// The opt-in, full-collision LAN profile extends these same linked nodes by surface.
const classicRange = 44;
const stepHeight = .28;
const edgeRise = .56;
const down = new Vector3(0, -1, 0);
const up = new Vector3(0, 1, 0);
const neighbours = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const movements = [...neighbours, [1, 1], [-1, 1], [1, -1], [-1, -1]];
const cellKey = (x, z) => x + ',' + z;

export function createArenaBoundary(start, nodes, tile = arenaTile) {
  const cells = new Map();
  for (const node of nodes) {
    const key = cellKey(node.x, node.z);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(node);
  }
  return (x, z, y) => {
    const gridX = (x - start.x) / tile, gridZ = (z - start.z) / tile;
    for (let i = Math.floor(gridX); i <= Math.ceil(gridX); i++) {
      for (let j = Math.floor(gridZ); j <= Math.ceil(gridZ); j++) {
        const column = cells.get(cellKey(i, j));
        if (column?.some(node => Math.abs(node.position.y - y) <= stepHeight &&
          Math.hypot(x - node.position.x, z - node.position.z) < tile * .82)) return true;
      }
    }
    return false;
  };
}

// Navigation probes are short. Index static collision bounds once per arena build
// so a probe does not raycast every object in the school.
export function createArenaRaycast(meshes) {
  const size = 4;
  const columns = new Map();
  const box = new Box3();
  const ray = new Raycaster();
  ray.firstHitOnly = true;
  for (const mesh of meshes) {
    if (mesh.isInstancedMesh) {
      mesh.computeBoundingBox();
      box.copy(mesh.boundingBox);
    } else {
      mesh.geometry.computeBoundingBox();
      box.copy(mesh.geometry.boundingBox);
    }
    box.applyMatrix4(mesh.matrixWorld);
    if (box.isEmpty()) continue;
    const entry = {mesh, bounds: box.clone()};
    for (let x = Math.floor(box.min.x / size); x <= Math.floor(box.max.x / size); x++) {
      for (let z = Math.floor(box.min.z / size); z <= Math.floor(box.max.z / size); z++) {
        const key = cellKey(x, z);
        if (!columns.has(key)) columns.set(key, []);
        columns.get(key).push(entry);
      }
    }
  }
  return (origin, direction, distance) => {
    const endX = origin.x + direction.x * distance;
    const endZ = origin.z + direction.z * distance;
    const endY = origin.y + direction.y * distance;
    const candidates = new Set();
    for (let x = Math.floor(Math.min(origin.x, endX) / size); x <= Math.floor(Math.max(origin.x, endX) / size); x++) {
      for (let z = Math.floor(Math.min(origin.z, endZ) / size); z <= Math.floor(Math.max(origin.z, endZ) / size); z++) {
        for (const {mesh, bounds} of columns.get(cellKey(x, z)) ?? []) {
          if (bounds.min.y <= Math.max(origin.y, endY) && bounds.max.y >= Math.min(origin.y, endY) &&
              bounds.min.x <= Math.max(origin.x, endX) && bounds.max.x >= Math.min(origin.x, endX) &&
              bounds.min.z <= Math.max(origin.z, endZ) && bounds.max.z >= Math.min(origin.z, endZ)) candidates.add(mesh);
        }
      }
    }
    ray.set(origin, direction);
    ray.far = distance;
    return ray.intersectObjects([...candidates], false)[0];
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

export function buildHuntArena(start, hit, extension = null) {
  const cells = new Map();
  const samples = new Map();
  const tile = arenaTile;
  const probe = new Vector3();
  const direction = new Vector3();

  const clearStep = createClearStep(hit);

  function sample(x, z, referenceHeight) {
    const sampleKey = cellKey(x, z) + ',' + referenceHeight;
    if (samples.has(sampleKey)) return samples.get(sampleKey);
    probe.set(start.x + x * tile, referenceHeight + edgeRise + .002, start.z + z * tile);
    const floor = hit(probe, down, 2 * (edgeRise + .002));
    if (!floor || (extension && !extension.allowed(floor))) {
      samples.set(sampleKey, null);
      return null;
    }
    const position = floor.point.clone();
    const key = cellKey(x, z) + ',' + Math.round(position.y * 1000);
    if (cells.has(key)) {
      const node = cells.get(key);
      samples.set(sampleKey, node);
      return node;
    }
    probe.copy(position).y += .07;
    let node = null;
    if (!hit(probe, up, 1.54)) {
      probe.y += 1.10;
      const blocked = neighbours.some(([dx, dz]) => hit(probe, direction.set(dx, 0, dz), .29));
      if (!blocked) node = {x, z, position, links: []};
    }
    cells.set(key, node);
    samples.set(sampleKey, node);
    return node;
  }

  function supportedEdge(from, to) {
    let height = from.y;
    // Match long diagonal sweeps to the authority's <= 15 cm support samples.
    const steps = extension && from.x !== to.x && from.z !== to.z ? 5 : 4;
    for (let i = 1; i < steps; i++) {
      const fraction = i / steps;
      probe.lerpVectors(from, to, fraction).y = height + stepHeight + .002;
      const floor = hit(probe, down, 2 * (stepHeight + .002));
      if (!floor || (extension && !extension.supported(floor))) return false;
      height = floor.point.y;
    }
    return Math.abs(height - to.y) <= stepHeight + .002;
  }

  // Seed the profile with a copy of the established layout. Changing the flood
  // frontier must never silently move the monitor, player starts or stations.
  const copies = new Map();
  if (extension) {
    for (const source of extension.base.nodes) {
      const {x, z, position} = source;
      const node = {x, z, position: position.clone(), links: []};
      cells.set(cellKey(x, z) + ',' + Math.round(position.y * 1000), node);
      copies.set(source, node);
    }
    for (const [source, copy] of copies) copy.links = source.links.map(link => copies.get(link));
  }
  const first = extension ? copies.get(extension.base.first) : sample(0, 0, start.y);
  if (!first) throw new Error('Hunt map has no playable starting point');
  const nodes = extension ? [...copies.values()] : [first];
  const depth = new Map(nodes.map(node => [node, 0]));
  for (const node of nodes) {
    for (const [dx, dz] of movements) {
      const x = node.x + dx, z = node.z + dz;
      if (!extension && Math.max(Math.abs(x), Math.abs(z)) > classicRange) continue;
      const adjacent = sample(x, z, node.position.y);
      if (!adjacent || node.links.includes(adjacent)) continue;
      if (dx && dz && Math.abs(node.position.y - adjacent.position.y) < .03 &&
          !extension?.diagonal(node.position, adjacent.position)) continue;
      if (!clearStep(node.position, adjacent.position)) continue;
      if (!supportedEdge(node.position, adjacent.position) || !supportedEdge(adjacent.position, node.position)) continue;
      node.links.push(adjacent);
      adjacent.links.push(node);
      if (!depth.has(adjacent)) {
        depth.set(adjacent, depth.get(node) + 1);
        // Fail closed on an unexpected export instead of silently clipping a route.
        if (extension && nodes.length >= 50000) throw new Error('Unexpected zone navigation size');
        nodes.push(adjacent);
      }
    }
  }

  if (extension) return createNavigationArena(start, nodes, first, copies.get(extension.base.hunterStart),
    extension.base.taskNodes.map(node => copies.get(node)), clearStep);

  const hunterStart = nodes.at(-1);
  const taskNodes = [];
  // Spread the checkpoints around the arena, away from the player and hunter spawn.
  // The first three keep their old depths; five more let larger rooms get up to eight panels
  // (rules in hunt-rules.js). A crowded map may offer fewer, but never fewer than three.
  for (const targetDepth of [4, 7, 10, 5, 8, 11, 6, 9]) {
    const candidates = nodes.filter(node => depth.get(node) >= 12 &&
      node.position.distanceToSquared(hunterStart.position) >= 16 &&
      taskNodes.every(task => node.position.distanceToSquared(task.position) >= 16)
    ).sort((a, b) => Math.abs(depth.get(a) - targetDepth * 4) - Math.abs(depth.get(b) - targetDepth * 4));
    if (candidates[0]) taskNodes.push(candidates[0]);
  }
  if (depth.get(hunterStart) < 7 || taskNodes.length < 3) {
    throw new Error('Hunt map has no connected route for three checkpoints');
  }

  return createNavigationArena(start, nodes, first, hunterStart, taskNodes, clearStep);
}

export function createClearStep(hit) {
  const probe = new Vector3(), direction = new Vector3();
  return function clearStep(from, to) {
    if (Math.abs(from.y - to.y) > edgeRise + .002) return false;
    const length = direction.set(to.x - from.x, 0, to.z - from.z).length();
    if (length < .001) return true;
    direction.divideScalar(length);
    const sweptHeight = Math.max(from.y, to.y);
    const offsets = Math.abs(direction.x * direction.z) > .01 ? [-.18, 0, .18] : [0];
    for (const offset of offsets) {
      for (const height of [.37, 1.22]) {
        probe.set(from.x - direction.z * offset, sweptHeight + height, from.z + direction.x * offset);
        if (hit(probe, direction, length)) return false;
        probe.set(to.x - direction.z * offset, sweptHeight + height, to.z + direction.x * offset);
        direction.negate();
        const blocked = hit(probe, direction, length);
        direction.negate();
        if (blocked) return false;
      }
    }
    return true;
  }
}

export function createNavigationArena(start, nodes, first, hunterStart, taskNodes, clearStep) {
  const contains = createArenaBoundary(start, nodes);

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
