import {scanSchoolProps} from '../school-props.js';
import {indexPropHitOwners} from '../prop-hit-owner.js';
import {createHash} from 'node:crypto';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {pathToFileURL} from 'node:url';
import {BackSide, Box3, BufferAttribute, BufferGeometry, DoubleSide, Triangle, Vector3} from 'three';
import {MeshBVH} from 'three-mesh-bvh';
import {findCoverSpots} from '../cover.js';
import {roomDoorKeys} from '../doors.js';
import {arenaMagic} from '../arena-collision.js';
import {serializeArenaNavigation} from '../arena-navigation.js';
import {buildSchoolHuntArena, createArenaRaycast} from '../hunt-arena.js';
import {validateSchoolMap} from '../school-map.js';
import {loadMapCollision} from './check_map_geometry.js';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const artifactDirectory = new URL('../internet/assets/', import.meta.url);

export async function prepareSourceArena() {
  const dist = new URL('../dist/', import.meta.url);
  const map = validateSchoolMap(JSON.parse(await readFile(new URL('school-map.json', dist))));
  const bytes = await readFile(new URL(map.geometry.url, dist));
  if (bytes.length !== map.geometry.bytes || sha256(bytes) !== map.geometry.sha256) throw new Error('Source geometry mismatch');
  const {meshes, hit, doors, sourceMeshes, packedSources} = await loadMapCollision(bytes, {extended: true});
  const {origin, arena} = buildSchoolHuntArena(map, createArenaRaycast(meshes));
  const propEntries = scanSchoolProps(sourceMeshes).entries;
  return {map, arena, origin, hit, meshes, propEntries, packedSources,
    interactions: describeSchool({meshes, hit, doors, propEntries})};
}

export function describeSchool({meshes, hit, doors, sourceMeshes, propEntries}) {
  return {
    covers: findCoverSpots({meshes, hit, requireShell: true, props: propEntries ?? scanSchoolProps(sourceMeshes ?? meshes).entries})
      .map(({id, entry, threshold, prop}) => ({id, ...(prop ? {prop} : {}), entry: entry.toArray(), threshold: threshold.toArray()}))
      .sort((a, b) => a.id.localeCompare(b.id, 'en')),
    doors: [...roomDoorKeys(doors)].flatMap(([key, hinge]) => {
      const leaf = hinge.userData.leafBounds;
      if (!leaf) return [];
      return [{
        key, center: hinge.localToWorld(leaf.getCenter(new Vector3())).toArray(),
        matrix: hinge.matrixWorld.toArray(),
        min: leaf.min.toArray(), max: leaf.max.toArray(),
      }];
    }),
  };
}

export function encodeArenaCollision({map, arena, origin, meshes, sourceMeshes, propEntries, packedSources, interactions}, {format = 2} = {}) {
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
  const {binary, pin} = encodeArenaCollision(await prepareSourceArena());
  await mkdir(artifactDirectory, {recursive: true});
  const compressed = gzipSync(binary, {level: 6});
  await writeFile(new URL('arena.bin.gz', artifactDirectory), compressed);
  await writeFile(new URL('pin.json', artifactDirectory), JSON.stringify(pin, null, 2) + '\n');
  console.log('Packed arena', pin.version, pin.bytes, 'bytes before compression and', compressed.length, 'bytes compressed');
}
