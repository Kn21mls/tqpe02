import {Vector3} from 'three';
import {arenaTile, createClearStep, createNavigationArena} from './hunt-arena.js';

// Bump this when runtime navigation rules change. Missing old caches fall back
// to the live graph without changing the map version used by room clients.
const format = 1;
export const navigationURL = (map, {currentRoom = false} = {}) =>
  `maps/nav${currentRoom ? "-network" : ""}-v${format}-${map.version}.json`;

// Same node/link layout as the existing Worker arena metadata, no clipped BVH.
export function serializeArenaNavigation(arena, origin) {
  const indexes = new Map(arena.nodes.map((node, index) => [node, index]));
  return {
    tile: arenaTile, origin: origin.toArray(),
    nodes: arena.nodes.map(node => [node.x, node.z, ...node.position]),
    links: arena.nodes.map(node => node.links.map(link => indexes.get(link))),
    hunter: indexes.get(arena.hunterStart), tasks: arena.taskNodes.map(node => indexes.get(node)),
  };
}

export function makeArenaNavigation(map, arena, origin) {
  return {format, version: map.version, geometrySha256: map.geometry.sha256, ...serializeArenaNavigation(arena, origin)};
}

export function readArenaNavigation(data, map, hit) {
  const bad = () => { throw new Error('Invalid school navigation'); };
  if (data?.format !== format || data.version !== map.version || data.geometrySha256 !== map.geometry.sha256
      || data.tile !== arenaTile) bad();
  const tuple = (value, n) => Array.isArray(value) && value.length === n && value.every(Number.isFinite);
  if (!tuple(data.origin, 3) || !Array.isArray(data.nodes) || data.nodes.length < 4 ||
      data.nodes.length > 100000 || !Array.isArray(data.links) || data.links.length !== data.nodes.length) bad();
  const {links, hunter, tasks} = data;
  const validIndex = index => Number.isInteger(index) && index >= 0 && index < data.nodes.length;
  if (!validIndex(hunter) || !Array.isArray(tasks) || tasks.length < 3 || tasks.length > 8 ||
      new Set(tasks).size !== tasks.length || tasks.some(task => !validIndex(task))) bad();
  const start = new Vector3(...data.origin);
  const nodes = data.nodes.map(record => {
    if (!tuple(record, 5)) bad();
    const [x, z, px, py, pz] = record;
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(z) ||
        Math.abs(px - (start.x + x * arenaTile)) > .001 || Math.abs(pz - (start.z + z * arenaTile)) > .001) bad();
    return {x, z, position: new Vector3(px, py, pz), links: []};
  });
  if (nodes[0].position.distanceToSquared(start) > .000001) bad();
  for (const [index, neighbours] of links.entries()) {
    if (!Array.isArray(neighbours) || neighbours.length > 16 || new Set(neighbours).size !== neighbours.length) bad();
    for (const other of neighbours) {
      if (!validIndex(other) || other === index || !Array.isArray(links[other]) || !links[other].includes(index)) bad();
      nodes[index].links.push(nodes[other]);
    }
  }
  const reachable = new Set([nodes[0]]);
  for (const node of reachable) for (const link of node.links) reachable.add(link);
  if (reachable.size !== nodes.length) bad();
  return createNavigationArena(start, nodes, nodes[0], nodes[hunter], tasks.map(index => nodes[index]), createClearStep(hit));
}

export async function loadArenaNavigation(map, hit, {fetchAsset = fetch, timeout = 1500, currentRoom = false} = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetchAsset(navigationURL(map, {currentRoom}), {signal: controller.signal, priority: 'low'});
    if (!response.ok) return null;
    return readArenaNavigation(await response.json(), map, hit);
  } catch {
    return null;
  } finally { clearTimeout(timer); }
}

// A LAN host may opt into a larger, full-collision profile. A missing or
// inconsistent response is not a reason to substitute the Solo graph.
export async function loadZoneNavigation(map, hit, revision, request = fetch) {
  const bad = () => { throw Error('Invalid LAN zone profile'); };
  if (typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision)) bad();
  const response = await request('/api/lan/navigation/' + revision, {
    signal: AbortSignal.timeout(10000), cache: 'no-store', credentials: 'omit', redirect: 'error',
  });
  if (!response.ok || response.headers.get('X-Nis-Zones') !== revision) bad();
  const bytes = await response.arrayBuffer();
  // WebCrypto is not available on plain HTTP private IPs. The URL, response,
  // admission check and map identity are still checked in that case.
  if (globalThis.crypto?.subtle) {
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    if (Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('') !== revision) bad();
  }
  return readArenaNavigation(JSON.parse(new TextDecoder().decode(bytes)), map, hit);
}
