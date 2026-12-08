import {createHash} from 'node:crypto';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {BackSide, Box3, BufferAttribute, BufferGeometry, DoubleSide, Triangle, Vector3} from 'three';
import {MeshBVH} from 'three-mesh-bvh';
import {arenaMagic} from '../arena-collision.js';
import {buildHuntArena, packArena, unpackArena, wallCorners, wallQuads} from '../hunt-arena.js';
import {validateSchoolMap} from '../school-map.js';
import {loadMapCollision} from './check_map_geometry.js';
import {mergedRaycaster} from './map-raycast.js';

export const arenaSpawnId = 'ground-floor';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const artifactDirectory = new URL('../internet/assets/', import.meta.url);
export const clientArenaFile = new URL('../dist/school-arena.json', import.meta.url);

// The open part of the school while the rest is unfinished (u/v: the building's diagonal axes, metres):
// the first-floor atrium hall (its double-height square plus 10 m around), the corridors from it to
// staircases A and D, those two staircases, and the whole second and third floors. Every walkable
// step out of it gets a wall.
const diagonal = Math.SQRT1_2;
const uv = ({x, z}) => [(x + z) * diagonal, (x - z) * diagonal];
const atrium = {u: [76.5, 85.5], v: [17.5, 26.5]};
const stairs = [[84.1, 39.3], [61.3, 17.5]];
const secondFloor = 3.3, firstFloor = 1.2;
const toAtrium = ([u, v]) => Math.hypot(Math.max(atrium.u[0] - u, 0, u - atrium.u[1]), Math.max(atrium.v[0] - v, 0, v - atrium.v[1]));
const nearStairs = ([u, v], list = stairs) => list.some(([su, sv]) => Math.hypot(u - su, v - sv) < 6);

function schoolZone(origin, hit) {
  const up = new Vector3(0, 1, 0), probe = new Vector3();
  const roofed = position => Boolean(hit(probe.copy(position).setY(position.y + .2), up, 20));
  // First walk: the ground floor and the two staircases, to find the corridors from the atrium.
  const lower = buildHuntArena(origin, hit, {walkOnly: true, zone(position) {
    if (!roofed(position)) return false;
    if (position.y < firstFloor) return true;
    return position.y < secondFloor && nearStairs(uv(position));
  }});
  const centre = lower.nearestNode(new Vector3((81 + 22) * diagonal, origin.y, (81 - 22) * diagonal));
  const corridor = [];
  for (const [su, sv] of stairs) {
    const foot = lower.nodes.filter(node => node.position.y >= firstFloor && node.position.y < secondFloor && nearStairs(uv(node.position), [[su, sv]]))
      .reduce((best, node) => {
        const [u, v] = uv(node.position), distance = Math.hypot(u - su, v - sv) + node.position.y * 4;
        return distance < best.distance ? {node, distance} : best;
      }, {node: null, distance: Infinity}).node;
    if (!foot) throw new Error('Staircase not reached: ' + su + ', ' + sv);
    const path = lower.route(centre, foot);
    if (!path.length) throw new Error('No ground-floor route to the staircase at ' + su + ', ' + sv);
    corridor.push(...path.filter(node => node.position.y < firstFloor).map(node => uv(node.position)));
  }
  return position => {
    const place = uv(position);
    if (!roofed(position)) return false;
    if (position.y >= secondFloor) return true;
    if (position.y >= firstFloor) return nearStairs(place);
    return toAtrium(place) <= 10 || corridor.some(([u, v]) => Math.hypot(place[0] - u, place[1] - v) <= 2.5);
  };
}

export async function prepareSourceArena() {
  const dist = new URL('../dist/', import.meta.url);
  const map = validateSchoolMap(JSON.parse(await readFile(new URL('school-map.json', dist))));
  const bytes = await readFile(new URL(map.geometry.url, dist));
  if (bytes.length !== map.geometry.bytes || sha256(bytes) !== map.geometry.sha256) throw new Error('Source geometry mismatch');
  const {meshes, doors} = await loadMapCollision(bytes, {extended: true});
  // Rounds play with every door open: room players cannot swing doors.
  for (const hinge of new Set(doors.values())) {
    hinge.rotation.y = Math.PI / 2;
    hinge.updateMatrix();
    hinge.updateMatrixWorld(true);
  }
  const hit = mergedRaycaster(meshes);
  const entry = map.spawns.find(item => item.id === arenaSpawnId);
  if (!entry) throw new Error('Missing arena spawn: ' + arenaSpawnId);
  const spawn = new Vector3().fromArray(entry.position);
  const floor = hit(spawn, new Vector3(0, -1, 0), 2.5);
  if (!floor) throw new Error('Invalid arena spawn');
  const origin = floor.point;
  const arena = buildHuntArena(origin, hit, {zone: schoolZone(origin, hit), hunterDepth: 70, hunterFloor: secondFloor});
  return {map, arena, origin, hit, meshes};
}

// Small detail the room server does not need for floors and sight lines: signage text, plants, seat
// upholstery and skirting, and triangles under 25 cm² (bevels, glyphs, handles).
const serverSkip = /^text_|leaf|plant|stem|кресел|подлокотник|skirting/i;
const smallestTriangle = .0025;

export function encodeArenaCollision({map, arena, origin, meshes}) {
  // The server needs the floor under a pose (1.3 m), sight lines between players and to panels, and
  // the room walls. Keep triangles near walkable cells: 2 m voxels around each cell, 3 m sideways,
  // 1.5 m down and 3.5 m up.
  const voxel = 2, occupied = new Set();
  const key = (x, y, z) => x + ',' + y + ',' + z;
  for (const {position} of arena.nodes) {
    for (let x = Math.floor((position.x - 3) / voxel); x <= Math.floor((position.x + 3) / voxel); x++) {
      for (let z = Math.floor((position.z - 3) / voxel); z <= Math.floor((position.z + 3) / voxel); z++) {
        for (let y = Math.floor((position.y - 1.5) / voxel); y <= Math.floor((position.y + 3.5) / voxel); y++) occupied.add(key(x, y, z));
      }
    }
  }
  const near = new Box3();
  function nearCells(box) {
    for (let x = Math.floor(box.min.x / voxel); x <= Math.floor(box.max.x / voxel); x++) {
      for (let y = Math.floor(box.min.y / voxel); y <= Math.floor(box.max.y / voxel); y++) {
        for (let z = Math.floor(box.min.z / voxel); z <= Math.floor(box.max.z / voxel); z++) if (occupied.has(key(x, y, z))) return true;
      }
    }
    return false;
  }
  const positions = [], indices = [];
  const triangle = new Triangle();
  const corners = [triangle.a, triangle.b, triangle.c];
  for (const mesh of meshes) {
    if (mesh.isInstancedMesh || mesh.isSkinnedMesh) throw new Error('Unsupported deforming collision mesh: ' + mesh.name);
    const geometry = mesh.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!nearCells(near.copy(geometry.boundingBox).applyMatrix4(mesh.matrixWorld))) continue;
    const attribute = geometry.attributes.position;
    const index = geometry.index;
    const ranges = Array.isArray(mesh.material) ? geometry.groups
      : [{start: 0, count: index?.count ?? attribute.count}];
    const mirrored = mesh.matrixWorld.determinant() < 0;
    const vertexIds = new Map();
    const ids = [0, 0, 0];
    for (const range of ranges) {
      const material = Array.isArray(mesh.material) ? mesh.material[range.materialIndex] : mesh.material;
      if (serverSkip.test(material.name)) continue;
      const start = Math.max(geometry.drawRange.start, range.start);
      const end = Math.min(geometry.drawRange.start + geometry.drawRange.count, range.start + range.count);
      for (let i = start; i + 2 < end; i += 3) {
        for (let k = 0; k < 3; k++) {
          ids[k] = index ? index.getX(i + k) : i + k;
          corners[k].fromBufferAttribute(attribute, ids[k]).applyMatrix4(mesh.matrixWorld);
        }
        if (triangle.getArea() < smallestTriangle || !nearCells(near.setFromPoints(corners))) continue;
        const [a, b, c] = ids.map((id, k) => {
          if (!vertexIds.has(id)) {
            vertexIds.set(id, positions.length / 3);
            const point = corners[k];
            positions.push(point.x - origin.x, point.y - origin.y, point.z - origin.z);
          }
          return vertexIds.get(id);
        });
        const reverse = mirrored !== (material.side === BackSide);
        indices.push(a, reverse ? c : b, reverse ? b : c);
        if (material.side === DoubleSide) indices.push(a, reverse ? b : c, reverse ? c : b);
      }
    }
  }
  // The room's walls, from the same rounded data the browser gets.
  const packed = packArena(arena);
  for (const wall of unpackArena(packed).walls) {
    const base = positions.length / 3;
    for (const point of wallCorners(wall, arena.tile)) positions.push(point.x - origin.x, point.y - origin.y, point.z - origin.z);
    // Both windings: rays from either side stop at the wall.
    for (const {corners: [a, b, c, d]} of wallQuads) {
      for (const [x, y, z] of [[a, b, c], [a, c, d]]) indices.push(base + x, base + y, base + z, base + x, base + z, base + y);
    }
  }

  const geometry = new BufferGeometry();
  const vertices = Float32Array.from(positions);
  geometry.setAttribute('position', new BufferAttribute(vertices, 3));
  geometry.setIndex(new BufferAttribute(Uint32Array.from(indices), 1));
  const tree = MeshBVH.serialize(new MeshBVH(geometry), {cloneBuffers: false});
  if (tree.roots.length !== 1) throw new Error('Unexpected multi-root collision tree');
  const json = Buffer.from(JSON.stringify({version: map.version, ...packed}));
  const metadata = Buffer.alloc(Math.ceil(json.length / 4) * 4, 0x20);
  json.copy(metadata);
  const header = new Uint32Array([arenaMagic, 2, metadata.length, vertices.length, tree.index.length, tree.roots[0].byteLength]);
  const binary = Buffer.concat([Buffer.from(header.buffer), metadata, Buffer.from(vertices.buffer),
    Buffer.from(tree.index.buffer), Buffer.from(tree.roots[0])]);
  return {binary, packed: {version: map.version, ...packed},
    pin: {version: map.version, geometrySha256: map.geometry.sha256, bytes: binary.length, sha256: sha256(binary)}};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const {binary, packed, pin} = encodeArenaCollision(await prepareSourceArena());
  await mkdir(artifactDirectory, {recursive: true});
  const compressed = gzipSync(binary, {level: 6});
  await writeFile(new URL('arena.bin.gz', artifactDirectory), compressed);
  await writeFile(new URL('pin.json', artifactDirectory), JSON.stringify(pin, null, 2) + '\n');
  // The browser's copy: the same cells, panel sites and walls, without the collision.
  await writeFile(clientArenaFile, JSON.stringify(packed) + '\n');
  console.log('Packed arena', pin.version, pin.bytes, 'bytes before compression and', compressed.length, 'bytes compressed;',
    packed.cells.length / 4, 'cells,', packed.sites.length / 4, 'panel sites,', packed.walls.length / 5, 'wall pieces');
}
