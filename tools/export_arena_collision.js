import {scanSchoolProps} from '../school-props.js';
import {indexPropHitOwners} from '../prop-hit-owner.js';
import {createHash} from 'node:crypto';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {BackSide, Box3, BufferAttribute, BufferGeometry, DoubleSide, Triangle, Vector3} from 'three';
import {MeshBVH} from 'three-mesh-bvh';
import {findCoverSpots} from '../cover.js';
import {pairedRoomLeaf, roomDoorKeys} from '../doors.js';
import {withOpenNavigationDoors, withRC07PortalOpen} from '../rc07-network-map.js';
import {arenaMagic} from '../arena-collision.js';
import {makeArenaNavigation, serializeArenaNavigation} from '../arena-navigation.js';
import {buildSchoolHuntArena, createArenaRaycast} from '../hunt-arena.js';
import {validateSchoolMap} from '../school-map.js';
import {readV108MapSource} from './build-v108-map.mjs';
import {loadMapCollision} from './check_map_geometry.js';
import {packSchoolInteractions, schoolInteractionsURL} from './school-map-cache.js';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const stableCoordinate = value => Math.round(value * 2 ** 24) / 2 ** 24 || 0;
export const artifactDirectory = new URL('../internet/assets/', import.meta.url);

// Read the exact source used by the browser build rather than an exported
// Blender file or a potentially stale generated dist copy.
export async function readArenaMap(rc07 = false, v108 = false) {
  const root = new URL('../', import.meta.url);
  const dist = new URL((rc07 || v108) ? 'dist/room-305/' : 'dist/', root);
  const map = validateSchoolMap(JSON.parse(await readFile(new URL(v108 ? 'school-v108.json' : 'school-map.json', dist))));
  const bytes = v108 ? await readV108MapSource(map.geometry) : rc07 ? Buffer.concat(await Promise.all([0,1].map(i =>
    readFile(new URL('preview-assets/room-305/school.glb.part' + i, root)))))
    : await readFile(new URL(map.geometry.url, dist));
  if (bytes.length !== map.geometry.bytes || sha256(bytes) !== map.geometry.sha256) throw new Error('Source geometry mismatch');
  return {map, bytes};
}

export async function prepareSourceArena(rc07 = false, v108 = false) {
  const {map, bytes} = await readArenaMap(rc07, v108);
  const {meshes, hit, doors, sourceMeshes, packedSources} = await loadMapCollision(bytes, {extended:true, room305:rc07 || v108, rc07, shut:map.shutDoors});
  const {origin, arena} = buildAuthorityNavigation(map, {meshes,doors}, rc07, v108);
  const propEntries = scanSchoolProps(sourceMeshes).entries;
  return {map, arena, origin, hit, meshes, propEntries, packedSources, stableCoordinates:v108,
    interactions: describeSchool({meshes, hit, doors, propEntries, stableCoordinates:v108, narrowest: v108 ? .22 : undefined})};
}

export const v108StairDoorKeys = ['5921:361:3422', '5824:1:3477'];

export function buildAuthorityNavigation(map, {meshes, doors}, rc07, v108 = false) {
  const build = () => buildSchoolHuntArena(map, createArenaRaycast(meshes));
  if (v108) {
    // The two actual stair doors connect both floors while open. Restore them
    // before packing any collision triangles or describing their closed pose.
    const byKey = roomDoorKeys(doors);
    const hinges = v108StairDoorKeys.map(key => byKey.get(key));
    if (hinges.some(hinge => !hinge)) throw Error('Missing v108 staircase door');
    return withOpenNavigationDoors(hinges.map(hinge => [hinge, 1]), build);
  }
  return rc07 ? withRC07PortalOpen(doors, build) : build();
}

export function describeSchool({meshes, hit, doors, sourceMeshes, propEntries, stableCoordinates = false, narrowest}) {
  const keys = roomDoorKeys(doors);
  const toKey = new Map([...keys].map(([key, hinge]) => [hinge, key]));
  return {
    covers: findCoverSpots({meshes, hit, requireShell: true, narrowest, props: propEntries ?? scanSchoolProps(sourceMeshes ?? meshes).entries})
      .map(({id, entry, threshold, prop}) => ({id, ...(prop ? {prop} : {}), entry: entry.toArray(), threshold: threshold.toArray()}))
      .sort((a, b) => a.id.localeCompare(b.id, 'en')),
    doors: [...keys].flatMap(([key, hinge]) => {
      const leaf = hinge.userData.leafBounds;
      if (!leaf) return [];
      const pair = toKey.get(pairedRoomLeaf(hinge));
      const shape = {
        center: hinge.localToWorld(leaf.getCenter(new Vector3())).toArray(),
        matrix: hinge.matrixWorld.toArray(),
        min: leaf.min.toArray(), max: leaf.max.toArray(),
      };
      // Hosts may differ by a few ULPs on diagonal hinges. Keep the exported
      // pose reproducible at sub-micrometre precision.
      if (stableCoordinates) for (const axis of Object.keys(shape)) shape[axis] = shape[axis].map(stableCoordinate);
      return [{
        key, ...(pair ? {pair} : {}), ...shape,
      }];
    }),
  };
}

export function encodeArenaCollision({map, arena, origin, meshes, sourceMeshes, propEntries, packedSources, interactions, stableCoordinates}, {format = 2} = {}) {
  if (format !== 1 && format !== 2) throw new Error('Unsupported arena format');
  // Movement stays within 1.07 m of a navigation cell. Player sight, panel
  // interactions and the downward movement probes use less than 3 m vertically.
  const box = new Box3().setFromPoints(arena.nodes.map(node => node.position))
    .expandByVector(new Vector3(3, 4, 3));
  const positions = [], indices = [];
  // The direct MeshBVH can re-order triangle indices but keeps the vertex
  // buffer untouched. Sparse runs over packed vertex indices therefore
  // survive packing. All three vertices have to agree before a hit can be
  // attributed to one object. Unknown/ambiguous vertices remain solid.
  const ownerRuns = [];
  let propIds = [], ownerOf, ownerCode;
  if (format === 2) {
    const entries = propEntries ?? scanSchoolProps(sourceMeshes ?? meshes).entries;
    ownerOf = indexPropHitOwners(entries);
    const counts = new Map();
    for (const {id} of entries) counts.set(id, (counts.get(id) ?? 0) + 1);
    propIds = [...counts].filter(([, count]) => count === 1).map(([id]) => id).sort();
    ownerCode = new Map(propIds.map((id, index) => [id, index]));
  }
  function recordOwner(index, id) {
    const owner = ownerCode.get(id);
    if (owner == null) return;
    const size = ownerRuns.length;
    if (ownerRuns[size - 2] === index && ownerRuns[size - 1] === owner) ownerRuns[size - 2]++;
    else ownerRuns.push(index, index + 1, owner);
  }
  const triangle = new Triangle();
  const corners = [triangle.a, triangle.b, triangle.c];
  for (const mesh of meshes) {
    if (mesh.isInstancedMesh || mesh.isSkinnedMesh) throw new Error('Unsupported deforming collision mesh: ' + mesh.name);
    const geometry = mesh.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (!geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld).intersectsBox(box)) continue;
    const attribute = geometry.attributes.position;
    const index = geometry.index;
    const ranges = Array.isArray(mesh.material) ? geometry.groups
      : [{start: 0, count: index?.count ?? attribute.count}];
    const mirrored = mesh.matrixWorld.determinant() < 0;
    const vertexIds = new Map();
    const provenance = packedSources?.get(mesh);
    const instanceOwner = provenance && ownerOf?.(provenance.mesh, 0, 0, 0, provenance.instance);
    const ids = [0, 0, 0];
    for (const range of ranges) {
      const material = Array.isArray(mesh.material) ? mesh.material[range.materialIndex] : mesh.material;
      const start = Math.max(geometry.drawRange.start, range.start);
      const end = Math.min(geometry.drawRange.start + geometry.drawRange.count, range.start + range.count);
      for (let i = start; i + 2 < end; i += 3) {
        for (let k = 0; k < 3; k++) {
          ids[k] = index ? index.getX(i + k) : i + k;
          corners[k].fromBufferAttribute(attribute, ids[k]).applyMatrix4(mesh.matrixWorld);
        }
        if (!box.intersectsTriangle(triangle)) continue;
        const [a, b, c] = ids.map((id, k) => {
          if (!vertexIds.has(id)) {
            const packedIndex = positions.length / 3;
            vertexIds.set(id, packedIndex);
            const owner = provenance ? instanceOwner : ownerOf?.(mesh, id, id, id);
            if (owner) recordOwner(packedIndex, owner);
            const point = corners[k];
            const x = point.x - origin.x, y = point.y - origin.y, z = point.z - origin.z;
            if (stableCoordinates) positions.push(stableCoordinate(x), stableCoordinate(y), stableCoordinate(z));
            else positions.push(x, y, z);
          }
          return vertexIds.get(id);
        });
        const reverse = mirrored !== (material.side === BackSide);
        indices.push(a, reverse ? c : b, reverse ? b : c);
        if (material.side === DoubleSide) indices.push(a, reverse ? b : c, reverse ? c : b);
      }
    }
  }

  const geometry = new BufferGeometry();
  const vertices = Float32Array.from(positions);
  geometry.setAttribute('position', new BufferAttribute(vertices, 3));
  geometry.setIndex(new BufferAttribute(Uint32Array.from(indices), 1));
  const tree = MeshBVH.serialize(new MeshBVH(geometry), {cloneBuffers: false});
  if (tree.roots.length !== 1) throw new Error('Unexpected multi-root collision tree');
  const json = Buffer.from(JSON.stringify({version: map.version, interactions, ...serializeArenaNavigation(arena, origin),
    ...(format === 2 ? {propIds} : {}),
  }));
  const metadata = Buffer.alloc(Math.ceil(json.length / 4) * 4, 0x20);
  json.copy(metadata);
  const header = new Uint32Array([arenaMagic, format, metadata.length, vertices.length, tree.index.length, tree.roots[0].byteLength]);
  const binary = Buffer.concat([Buffer.from(header.buffer), metadata, Buffer.from(vertices.buffer),
    Buffer.from(tree.index.buffer), Buffer.from(tree.roots[0]),
    ...(format === 2 ? [Buffer.from(Uint32Array.from(ownerRuns).buffer)] : []),
  ]);
  return {binary, pin: {version: map.version, geometrySha256: map.geometry.sha256, bytes: binary.length, sha256: sha256(binary)}};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await mkdir(artifactDirectory, {recursive: true});
  const variants = process.argv.includes('--v108') ? ['v108'] : process.argv.includes('--rc07') ? ['rc07']
    : process.argv.includes('--legacy') ? ['legacy'] : ['legacy', 'rc07', 'v108'];
  for (const variant of variants) {
    const suffix = variant === 'legacy' ? '' : '-' + variant;
    const source = await prepareSourceArena(variant === 'rc07', variant === 'v108');
    const {binary, pin} = encodeArenaCollision(source);
    const compressed = gzipSync(binary, {level: 6});
    if (compressed.length > 25 * 1024 * 1024) throw Error('Arena exceeds the 25 MiB Worker individual asset limit');
    await writeFile(new URL('arena' + suffix + '.bin.gz', artifactDirectory), compressed);
    await writeFile(new URL('pin' + suffix + '.json', artifactDirectory), JSON.stringify(pin, null, 2) + '\n');
    if (suffix) {
      const nav = makeArenaNavigation(source.map, source.arena, source.origin);
      const url = new URL('../dist/room-305/maps/nav-network-v1-' + pin.version + '.json', import.meta.url);
      await writeFile(url, JSON.stringify(nav) + '\n');
    }
    if (variant === 'v108') {
      const url = new URL('../dist/room-305/' + schoolInteractionsURL(source.map), import.meta.url);
      await writeFile(url, JSON.stringify(packSchoolInteractions(source.map, source.interactions)) + '\n');
    }
    console.log('Packed arena', pin.version, pin.bytes, 'bytes before compression and', compressed.length, 'bytes compressed');
  }
}
