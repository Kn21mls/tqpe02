import {createMapInstanceCulling} from './map-instance-culling.js';
import {BufferGeometry, Frustum, Matrix4, Mesh, Object3D} from 'three';

// These static, opaque materials are independently identified in the packed
// school. Do not include doors, furniture/hardware, glass or animated meshes.
const staticMaterial = /^(text_(black|white)|leaf_(mid|dark)|plant_stem|window_frame|wall_(int|ext|class)|skirting|77 · Молочная глазурь|folding_white)$/;
export const profiledMapGeometry = 'd61c2ff1fe8ce791fad3e165a74e39bf0a0a3c1cb1df8f81c4e3c0f63e8d0e66';
const chunkSize = 128;
const epsilon = .0001;

export function indexChunkBounds(tree, triangleCount, size = chunkSize) {
  if (!tree || tree.indirect || triangleCount <= 0) return null;
  const chunks = new Float64Array(Math.ceil(triangleCount / size) * 6);
  let triangles = 0;
  for (let i = 0; i < chunks.length; i += 6) {
    chunks.fill(Infinity, i, i + 3);
    chunks.fill(-Infinity, i + 3, i + 6);
  }
  // The direct BVH indexes the same, contiguous triangles the source renders.
  // A leaf straddling two coarse ranges contributes conservatively to both.
  tree.traverse((_, leaf, bounds, offset, count) => {
    if (!leaf || !count) return;
    triangles += count;
    for (let n = Math.floor(offset / size); n <= Math.floor((offset + count - 1) / size); n++) {
      const start = n * 6;
      for (let axis = 0; axis < 3; axis++) {
        chunks[start + axis] = Math.min(chunks[start + axis], bounds[axis]);
        chunks[start + axis + 3] = Math.max(chunks[start + axis + 3], bounds[axis + 3]);
      }
    }
  });
  if (triangles !== triangleCount || !chunks.every(Number.isFinite)) return null;
  return chunks;
}

export function visibleIndexRange(chunks, planes, triangleCount, result, size = chunkSize) {
  let first = chunks.length, last = -1;
  const visible = i => {
    for (const {normal, constant} of planes) {
      const {x, y, z} = normal;
      const furthest = x * chunks[i + (x >= 0 ? 3 : 0)] + y * chunks[i + (y >= 0 ? 4 : 1)] +
        z * chunks[i + (z >= 0 ? 5 : 2)] + constant;
      if (furthest < -epsilon) return false;
    }
    return true;
  };
  // A single contiguous range preserves existing triangle order and cannot add
  // a draw. Only reject leading/trailing chunks; keep gaps in between.
  for (let i = 0; i < chunks.length; i += 6) if (visible(i)) { first = i; break; }
  for (let i = chunks.length - 6; i >= first; i -= 6) if (visible(i)) { last = i; break; }
  result.start = first / 6 * size * 3;
  result.count = last < 0 ? 0 : (Math.min(triangleCount, (last / 6 + 1) * size) * 3 - result.start);
  return result;
}

export function createMapRenderRanges(meshes, doors, {instanceCulling = false} = {}) {
  const culling = instanceCulling ? createMapInstanceCulling(meshes, doors) : null;
  const entries = [];
  for (const source of meshes) {
    const geometry = source.geometry, material = source.material, index = geometry?.index;
    if (!source.parent || source.children.length || source.isInstancedMesh || source.isSkinnedMesh || doors.has(source) ||
      source.customDepthMaterial || source.customDistanceMaterial || source.onBeforeRender !== Object3D.prototype.onBeforeRender ||
      source.onAfterRender !== Object3D.prototype.onAfterRender || !source.frustumCulled ||
      !index || index.count < 27000 || index.count % 3 || geometry.drawRange.start !== 0 ||
      geometry.drawRange.count < index.count || Object.keys(geometry.morphAttributes).length ||
      !material || Array.isArray(material) || material.transparent || !material.depthWrite ||
      material.displacementMap || !staticMaterial.test(material.name)) continue;
    const chunks = indexChunkBounds(geometry.boundsTree, index.count / 3);
    if (!chunks) continue;
    const view = new BufferGeometry();
    for (const [name, attr] of Object.entries(geometry.attributes)) view.setAttribute(name, attr);
    view.setIndex(index); // Same GPU attribute/index buffers; no triangle copying.
    view.boundingSphere = geometry.boundingSphere;
    view.boundingBox = geometry.boundingBox;
    const proxy = new Mesh(view, material);
    proxy.matrixAutoUpdate = false;
    proxy.frustumCulled = false; // Already tested precisely against the actual view each pass.
    proxy.visible = false;
    proxy.renderOrder = source.renderOrder;
    proxy.layers.mask = source.layers.mask;
    source.parent.add(proxy);
    entries.push({source, geometry, material, index, chunks, proxy, indexVersion: index.version,
      position: geometry.attributes.position, positionVersion: geometry.attributes.position.version});
  }
  const frustum = new Frustum(), outer = new Frustum(), clip = new Matrix4(), local = new Matrix4(), used = [];
  const range = {start: 0, count: 0};
  return {
    begin(camera) {
      culling?.begin(camera);
      camera.updateWorldMatrix(true, false);
      clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      outer.setFromProjectionMatrix(clip);
      for (const entry of entries) {
        const {source, geometry, material, index, chunks, proxy} = entry;
        if (!source.visible || source.geometry !== geometry || geometry.index !== index || source.material !== material ||
          geometry.drawRange.start !== 0 || geometry.drawRange.count < index.count || material.transparent || material.displacementMap ||
          index.version !== entry.indexVersion || geometry.attributes.position !== entry.position ||
          entry.position.version !== entry.positionVersion ||
          source.onBeforeRender !== Object3D.prototype.onBeforeRender || source.onAfterRender !== Object3D.prototype.onAfterRender ||
          !outer.intersectsObject(source)) continue;
        // In local coordinates a plane conservatively bounds every indexed
        // vertex even if the GLB node was rotated, scaled or mirrored.
        frustum.setFromProjectionMatrix(local.multiplyMatrices(clip, source.matrixWorld));
        visibleIndexRange(chunks, frustum.planes, index.count / 3, range);
        if (range.count >= index.count * .95) continue;
        used.push(entry);
        source.visible = false;
        if (range.count > 0) {
          proxy.matrix.copy(source.matrix);
          proxy.layers.mask = source.layers.mask;
          proxy.renderOrder = source.renderOrder;
          proxy.matrixWorldNeedsUpdate = true;
          proxy.geometry.setDrawRange(range.start, range.count);
          proxy.visible = true;
        }
      }
    },
    end() {
      for (const {source, proxy} of used) { source.visible = true; proxy.visible = false; }
      used.length = 0;
      culling?.end();
    },
  };
}
