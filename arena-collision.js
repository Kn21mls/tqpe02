import {BufferAttribute, BufferGeometry, FrontSide, Ray, Vector3} from 'three';
import {MeshBVH} from 'three-mesh-bvh';
import {createArenaBoundary} from './hunt-arena.js';

// Bundled by Wrangler as static binary data. Offsets below refer to little-endian
// 32-bit words: magic, format, padded JSON bytes, position count, index count, BVH bytes.
// Format 2 optionally appends sparse vertex ownership triples (start,end,id index).
export const arenaMagic = 0x53494e41;
const headerBytes = 24;

export function readArenaCollision(bytes, mapVersion) {
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength < headerBytes) throw new Error('Invalid arena collision');
  const [magic, format, jsonBytes, positionCount, indexCount, treeBytes] = new Uint32Array(bytes, 0, 6);
  const positionsAt = headerBytes + jsonBytes;
  const indicesAt = positionsAt + positionCount * 4;
  const treeAt = indicesAt + indexCount * 4;
  const ownersAt = treeAt + treeBytes, ownershipBytes = bytes.byteLength - ownersAt;
  if (magic !== arenaMagic || (format !== 1 && format !== 2) || jsonBytes % 4 || positionCount % 3 || !positionCount ||
      indexCount % 3 || !indexCount || !treeBytes || treeBytes % 32 || ownershipBytes < 0 ||
      (format === 1 ? ownershipBytes !== 0 : ownershipBytes % 12 !== 0)) {
    throw new Error('Invalid arena collision sections');
  }
  const info = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, headerBytes, jsonBytes)));
  if (info.version !== mapVersion || !/^[0-9a-f]{64}$/.test(mapVersion)) throw new Error('Arena and map versions differ');
  const propCodes = new Map();
  let owners;
  if (format === 2) {
    if (!Array.isArray(info.propIds) || info.propIds.length > 4096 ||
        !info.propIds.every(id => typeof id === 'string' && /^[a-z0-9_]{1,28}#[a-z0-9]{1,12}$/i.test(id))) {
      throw new Error('Invalid arena ownership names');
    }
    for (const [code, id] of info.propIds.entries()) {
      if (propCodes.has(id)) throw new Error('Duplicate arena ownership name');
      propCodes.set(id, code);
    }
    owners = new Uint32Array(bytes, ownersAt, ownershipBytes / 4);
    let previous = 0;
    for (let i = 0; i < owners.length; i += 3) {
      const a = owners[i], b = owners[i + 1], code = owners[i + 2];
      if (a < previous || b <= a || b > positionCount / 3 || code >= propCodes.size) {
        throw new Error('Invalid arena ownership runs');
      }
      previous = b;
    }
  }
  function ownerOfVertex(index) {
    let low = 0, high = owners.length / 3;
    while (low < high) {
      const middle = (low + high) >>> 1;
      const offset = middle * 3;
      if (index < owners[offset]) high = middle;
      else if (index >= owners[offset + 1]) low = middle + 1;
      else return owners[offset + 2];
    }
    return -1;
  }
  function faceOwnedBy(face, code) {
    return face && ownerOfVertex(face.a) === code && ownerOfVertex(face.b) === code && ownerOfVertex(face.c) === code;
  }
  const node = ([x, z, px, py, pz]) => ({x, z, position: new Vector3(px, py, pz)});
  const nodes = info.nodes.map(node);
  if (info.links && info.links.length !== nodes.length) throw new Error('Invalid arena navigation links');
  for (const [index, node] of nodes.entries()) {
    node.links = (info.links?.[index] ?? []).map(link => {
      if (!Number.isInteger(link) || !nodes[link]) throw new Error('Invalid arena navigation link');
      return nodes[link];
    });
  }
  const origin = new Vector3().fromArray(info.origin);
  const arena = {
    nodes, hunterStart: nodes[info.hunter], taskNodes: info.tasks.map(index => nodes[index]),
    contains: createArenaBoundary(origin, nodes, info.tile ?? 1.3),
  };

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(bytes, positionsAt, positionCount), 3));
  const tree = MeshBVH.deserialize({
    roots: [bytes.slice(treeAt, ownersAt)], index: new Uint32Array(bytes, indicesAt, indexCount)
  }, geometry);
  const ray = new Ray();
  function hit(position, heading, distance, ignorePropId) {
    ray.origin.subVectors(position, origin);
    ray.direction.copy(heading);
    let result = tree.raycastFirst(ray, FrontSide, 0, distance);
    const code = propCodes.get(ignorePropId);
    if (code != null && faceOwnedBy(result?.face, code)) {
      // Preserve even coincident geometry. An epsilon/advanced ray origin
      // could skip an unowned wall triangle tied with a furniture triangle.
      result = null;
      for (const candidate of tree.raycast(ray, FrontSide, 0, distance)) {
        if (faceOwnedBy(candidate.face, code) || (result && result.distance <= candidate.distance)) continue;
        result = candidate;
      }
    }
    if (result) result.point.add(origin);
    return result;
  }
  return {arena, hit, interactions: info.interactions};
}
