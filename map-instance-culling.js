import {Box3, DynamicDrawUsage, Frustum, InstancedMesh, Matrix4, Object3D} from 'three';

function opaque(source) {
  const material = source.material;
  return material && !Array.isArray(material) && !material.transparent && material.depthWrite &&
    !material.transmission && !material.displacementMap && !material.isShaderMaterial &&
    source.onBeforeRender === Object3D.prototype.onBeforeRender &&
    source.onAfterRender === Object3D.prototype.onAfterRender;
}

// A little leeway for camera/view transforms performed in float32 by WebGL.
// No portals, wall guesses or depth tests: reject only when all vertices are
// guaranteed to be behind one of the actual six clip planes.
export function boxOutsideFrustum(box, planes, epsilon = .001) {
  const {min, max} = box;
  for (const plane of planes) {
    const {x, y, z} = plane.normal;
    if (x * (x < 0 ? min.x : max.x) + y * (y < 0 ? min.y : max.y) +
        z * (z < 0 ? min.z : max.z) + plane.constant < -epsilon) return true;
  }
  return false;
}

// Only takes whole, non-animated opaque leaves on the pinned school map.
// Collision/physics uses the original mesh and instance ids. The transient
// proxy preserves visible instances in input order and shares all geometry.
export function createMapInstanceCulling(meshes, doors) {
  const entries = [];
  const local = new Box3(), transform = new Matrix4();
  for (const source of meshes) {
    const {geometry, material} = source, index = geometry?.index, position = geometry?.attributes.position;
    const tree = geometry?.boundsTree;
    if (!source.parent || source.children.length || source.matrixAutoUpdate || !source.frustumCulled ||
      source.isSkinnedMesh || doors.has(source) || !opaque(source) || !index?.count || !position?.count ||
      !tree || tree.indirect || geometry.drawRange.start !== 0 || geometry.drawRange.count < index.count ||
      Object.keys(geometry.morphAttributes).length) continue;
    tree.getBoundingBox(local);
    if (local.isEmpty()) continue;
    const world = source.matrixWorld.clone(), box = new Box3();
    const entry = {source, parent:source.parent, geometry, material, index, position, world, box,
      indexVersion:index.version, positionVersion:position.version};
    if (source.isInstancedMesh) {
      // Avoid per-frame copying for tiny groups, but still tighten the whole
      // group bound. Materials with instance color/morph vary per instance.
      const count = source.count, attr = source.instanceMatrix;
      if (count < 1 || count * 16 > attr.array.length || source.morphTexture || source.instanceColor) continue;
      const boxes = count >= 3 && count * index.count >= 900 ? [] : null;
      for (let i = 0; i < count; i++) {
        source.getMatrixAt(i, transform);
        // Two stages enclose positions after both GPU matrix multiplications.
        const b = local.clone().applyMatrix4(transform).applyMatrix4(world);
        box.union(b); boxes?.push(b);
      }
      entry.instances = {count, attr, version:attr.version, boxes, proxy:null,
        ids:boxes ? new Uint32Array(count) : null, selected:boxes ? new Uint32Array(count) : null};
    } else {
      box.copy(local).applyMatrix4(world);
    }
    if (!Number.isFinite(box.min.lengthSq() + box.max.lengthSq())) continue;
    entries.push(entry);
  }
  const used = [], frustum = new Frustum(), clip = new Matrix4();
  return {
    begin(camera) {
      // The caller of the original controller already updated camera world
      // state, but standalone consumers should not have to do so.
      camera.updateWorldMatrix(true,false);
      frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const planes = frustum.planes;
      for (const entry of entries) {
        const {source, parent, geometry, material, index, position, world, box, instances} = entry;
        if (!source.visible) continue;
        const outside = boxOutsideFrustum(box, planes);
        if (!outside && !instances?.boxes) continue;
        if (source.parent !== parent || source.matrixAutoUpdate || source.matrixWorldNeedsUpdate ||
          !source.matrixWorld.equals(world) || !source.frustumCulled ||
          source.children.length || !opaque(source) || source.geometry !== geometry || source.material !== material ||
          geometry.index !== index || index.version !== entry.indexVersion ||
          geometry.attributes.position !== position || position.version !== entry.positionVersion ||
          geometry.drawRange.start !== 0 || geometry.drawRange.count < index.count) continue;
        if (instances && (source.instanceColor || source.morphTexture || source.count !== instances.count ||
          source.instanceMatrix !== instances.attr || instances.attr.version !== instances.version)) continue;
        if (outside) {
          source.visible = false;
          used.push(entry);
          continue;
        }
        const {boxes, selected, ids, attr, count} = instances;
        let length = 0;
        for (let i = 0; i < count; i++) if (!boxOutsideFrustum(boxes[i], planes)) selected[length++] = i;
        if (length === count) continue;
        used.push(entry);
        source.visible = false;
        if (!length) continue;
        // This swap is one draw, not one draw per surviving group.
        if (!instances.proxy) {
          const proxy = new InstancedMesh(geometry, material, count);
          proxy.instanceMatrix.setUsage(DynamicDrawUsage);
          proxy.matrixAutoUpdate = proxy.matrixWorldAutoUpdate = false;
          proxy.frustumCulled = false;
          source.parent.add(proxy);
          instances.proxy = proxy;
          instances.last = -1;
        }
        const proxy = instances.proxy;
        let changed = length !== instances.last;
        for (let n = 0; !changed && n < length; n++) changed = selected[n] !== ids[n];
        if (changed) {
          ids.set(selected);
          const dst = proxy.instanceMatrix;
          for (let n = 0; n < length; n++) dst.array.set(attr.array.subarray(ids[n]*16,ids[n]*16+16),n*16);
          dst.clearUpdateRanges(); dst.addUpdateRange(0,length*16); dst.needsUpdate = true;
          instances.last = length;
        }
        proxy.count = length;
        proxy.matrixWorld.copy(world);
        proxy.layers.mask = source.layers.mask;
        proxy.renderOrder = source.renderOrder;
        proxy.visible = true;
      }
    },
    end() {
      for (const {source,instances} of used) {
        if (instances?.proxy) instances.proxy.visible = false;
        source.visible = true;
      }
      used.length = 0;
    },
  };
}
