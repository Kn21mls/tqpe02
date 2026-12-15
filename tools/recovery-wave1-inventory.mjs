import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const root = resolve(process.argv[2] ?? '.');
const read = name => readFileSync(resolve(root, name));
const json = name => JSON.parse(read(name));
const digest = value => createHash('sha256').update(value).digest('hex');
const fail = message => { throw new Error(message); };

const {gameModes, roomModeAvailable} = await import(pathToFileURL(resolve(root, 'game-modes.js')).href);
const {readArenaNavigation, navigationURL} = await import(pathToFileURL(resolve(root, 'arena-navigation.js')).href);
const publicConfig = json('dist/room-service.json');
const routes = Object.fromEntries(Object.entries(gameModes).map(([id, def]) => [
  id, {
    solo: def.solo ? '/room-305/index.html#' + def.solo : null,
    roomClient: def.multiplayer ? 'directory pin: legacy /index.html or RC07 /room-305/online.html' : null,
    staticOnlineAdvertised: roomModeAvailable(id, publicConfig.modes),
    requiresLiveCapability: id === 'operators',
  },
]));
function glbStats(bytes) {
  const end = 20 + bytes.readUInt32LE(12);
  if (bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(4) !== 2 ||
      bytes.readUInt32LE(8) !== bytes.length || end > bytes.length ||
      bytes.toString('ascii', 16, 20) !== 'JSON') fail('Not a consistent GLB v2 JSON header');
  const gltf = JSON.parse(bytes.toString('utf8', 20, end));
  const meshes = gltf.meshes ?? [];
  let triangleIndices = 0, otherPrimitives = 0;
  for (const {primitives} of meshes) for (const p of primitives) {
    if ((p.mode ?? 4) !== 4) { otherPrimitives++; continue; }
    const count = gltf.accessors[p.indices ?? p.attributes.POSITION]?.count;
    if (!Number.isSafeInteger(count) || count < 0 || count % 3) fail('Invalid triangle accessor count');
    triangleIndices += count;
  }
  return {
    nodes: gltf.nodes?.length ?? 0,
    uniqueMeshDefinitions: meshes.length,
    trianglesAcrossUniqueMeshDefinitions: triangleIndices / 3,
    otherPrimitives,
    embedsImages: gltf.images?.length ?? 0,
  };
}
function auditPath(dir, network) {
  const map = json(dir + '/school-map.json');
  const geom = read(dir + '/' + map.geometry.url);
  if (geom.length !== map.geometry.bytes || digest(geom) !== map.geometry.sha256) fail('Geometry pin mismatch: ' + dir);
  const navFile = dir + '/' + navigationURL(map, {currentRoom:network});
  const navBytes = read(navFile);
  const raw = JSON.parse(navBytes);
  const arena = readArenaNavigation(raw, map, () => undefined);
  const stands = arena.nodes.map(node => node.position);
  const acceptedHeights = stands.map(node => node.y);
  // Diagnostic only. Looks for a nearby nav sample at a plausible standing-eye
  // offset from a spawn or anchor; this is NOT a movement/collision proof.
  const nearby = ([x,y,z], radius) => stands.filter(n =>
    Math.hypot(n.x-x,n.z-z) < radius && y-n.y >= -0.28 && y-n.y <= 2.2).length;
  return {
    mapVersion: map.version,
    glb: {sha256: map.geometry.sha256, bytes: geom.length, ...glbStats(geom)},
    hasRoom305Anchors: !!map.operatorsReview,
    navigation: {
      sha256:digest(navBytes), bytes: navBytes.length, nodes: stands.length,
      edges: raw.links.reduce((sum, links) => sum + links.length, 0) / 2,
      tileMetres:raw.tile,
      maxHorizontalChebyshevMetres: Math.max(...raw.nodes.map(n => Math.max(Math.abs(n[0]),Math.abs(n[1])))) * raw.tile,
      minWorldFloorY: +Math.min(...acceptedHeights).toFixed(3),
      maxWorldFloorY: +Math.max(...acceptedHeights).toFixed(3),
      namedSpawnsWithNearbyNavSample: Object.fromEntries(map.spawns.map(s =>
        [s.id, nearby(s.position, .42) > 0])),
      room305EntrySamplesWithin5m: map.operatorsReview ? nearby(map.operatorsReview.entry.position, 5) : null,
    },
  };
}
console.log(JSON.stringify({
  classification: 'Static asset and nav-cache integrity only; not a route or device acceptance test',
  protocol: publicConfig.protocol,
  routes,
  maps: {
    legacy: auditPath('dist', false),
    rc07Solo: auditPath('dist/room-305', false),
    rc07Network: auditPath('dist/room-305', true),
  },
}, null, 2));
