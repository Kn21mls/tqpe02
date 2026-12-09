import {BufferAttribute, BufferGeometry, FrontSide, Ray, Vector3} from 'three';
import {MeshBVH} from 'three-mesh-bvh';
import {createArenaBoundary} from './hunt-arena.js';

// Bundled by Wrangler as static binary data. Offsets below refer to little-endian
// 32-bit words: magic, format, padded JSON bytes, position count, index count, BVH bytes.
export const arenaMagic = 0x53494e41;
const headerBytes = 24;

export function readArenaCollision(bytes, mapVersion) {
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength < headerBytes) throw new Error('Invalid arena collision');
  const [magic, format, jsonBytes, positionCount, indexCount, treeBytes] = new Uint32Array(bytes, 0, 6);
  const positionsAt = headerBytes + jsonBytes;
  const indicesAt = positionsAt + positionCount * 4;
  const treeAt = indicesAt + indexCount * 4;
  if (magic !== arenaMagic || format !== 1 || jsonBytes % 4 || positionCount % 3 || !positionCount ||
      indexCount % 3 || !indexCount || !treeBytes || treeBytes % 32 || treeAt + treeBytes !== bytes.byteLength) {
    throw new Error('Invalid arena collision sections');
  }
  const info = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, headerBytes, jsonBytes)));
  if (info.version !== mapVersion || !/^[0-9a-f]{64}$/.test(mapVersion)) throw new Error('Arena and map versions differ');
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
    roots: [bytes.slice(treeAt)], index: new Uint32Array(bytes, indicesAt, indexCount)
  }, geometry);
  const ray = new Ray();
  function hit(position, heading, distance) {
    ray.origin.subVectors(position, origin);
    ray.direction.copy(heading);
    const result = tree.raycastFirst(ray, FrontSide, 0, distance);
    if (result) result.point.add(origin);
    return result;
  }
  return {arena, hit, interactions: info.interactions};
}
