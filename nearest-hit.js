import {Box3, InstancedMesh, Matrix4, Vector3} from 'three';
import {acceleratedRaycast} from 'three-mesh-bvh';

const boundsEpsilon = 1e-6;

// Cache an enclosing world AABB for BVH-backed meshes and for whole instanced
// groups. Door and furniture transforms, instance and geometry versions are
// rechecked; skinning, morphs and custom raycasts stay on Three’s own path.
export function createNearestHit(raycaster, meshes) {
  const cache = new WeakMap();
  const candidates = [], hits = [];
  const point = new Vector3();
  const local = new Box3();
  const instance = new Matrix4(), one = new Box3();
  function absoluteBounds(mesh) {
    const {geometry, matrixWorld} = mesh, instances = mesh.isInstancedMesh === true;
    if (mesh.raycast !== (instances ? InstancedMesh.prototype.raycast : acceleratedRaycast) || !geometry?.boundsTree ||
        mesh.isSkinnedMesh || mesh.morphTargetInfluences || mesh.morphTexture) return null;
    const position = geometry.attributes.position;
    if (!position) return null;
    const version = position.isInterleavedBufferAttribute ? position.data.version : position.version;
    let entry = cache.get(mesh);
    if (!entry) {
      entry = {box: new Box3(), matrix: new Matrix4(), geometry: null};
      cache.set(mesh, entry);
    }
    const changed = entry.geometry !== geometry || entry.position !== position ||
      entry.positionVersion !== version || entry.bvh !== geometry.boundsTree ||
      (instances && (entry.count !== mesh.count || entry.places !== mesh.instanceMatrix ||
        entry.placesVersion !== mesh.instanceMatrix.version));
    if (changed || !entry.matrix.equals(matrixWorld)) {
      entry.geometry = geometry;
      entry.position = position;
      entry.positionVersion = version;
      entry.bvh = geometry.boundsTree;
      entry.matrix.copy(matrixWorld);
      geometry.boundsTree.getBoundingBox(local);
      if (instances) {
        entry.count = mesh.count;
        entry.places = mesh.instanceMatrix;
        entry.placesVersion = mesh.instanceMatrix.version;
        entry.box.makeEmpty();
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, instance);
          entry.box.union(one.copy(local).applyMatrix4(instance.premultiply(matrixWorld)));
        }
        entry.box.expandByScalar(boundsEpsilon);
      } else {
        // Expand for roundoff through a scaled/rotated transform, never inward.
        entry.box.copy(local).applyMatrix4(matrixWorld).expandByScalar(boundsEpsilon);
      }
    }
    return entry.box;
  }

  // One step of the player asks dozens of short rays while nothing in the
  // school moves. Look every mesh up once, keep the bounds side by side.
  let flat = new Float64Array(0), steadyCount = -1;
  function survey() {
    steadyCount = meshes.length;
    if (flat.length < steadyCount * 6) flat = new Float64Array(steadyCount * 6 + 600);
    for (let i = 0, at = 0; i < steadyCount; i++, at += 6) {
      const box = absoluteBounds(meshes[i]);
      if (!box) { flat[at] = flat[at + 1] = flat[at + 2] = -Infinity; flat[at + 3] = flat[at + 4] = flat[at + 5] = Infinity; }
      else {
        flat[at] = box.min.x; flat[at + 1] = box.min.y; flat[at + 2] = box.min.z;
        flat[at + 3] = box.max.x; flat[at + 4] = box.max.y; flat[at + 5] = box.max.z;
      }
    }
  }
  function gatherSteady(origin, heading, far) {
    if (steadyCount !== meshes.length) survey();
    // The segment's own bounds first, then the exact slab test of the ray.
    const {x, y, z} = origin, ex = x + heading.x * far, ey = y + heading.y * far, ez = z + heading.z * far;
    const x0 = Math.min(x, ex) - boundsEpsilon, x1 = Math.max(x, ex) + boundsEpsilon;
    const y0 = Math.min(y, ey) - boundsEpsilon, y1 = Math.max(y, ey) + boundsEpsilon;
    const z0 = Math.min(z, ez) - boundsEpsilon, z1 = Math.max(z, ez) + boundsEpsilon;
    const farSquared = far * far;
    for (let i = 0, at = 0; i < steadyCount; i++, at += 6) {
      if (flat[at] > x1 || flat[at + 3] < x0 || flat[at + 2] > z1 || flat[at + 5] < z0 ||
          flat[at + 1] > y1 || flat[at + 4] < y0) continue;
      const mesh = meshes[i];
      if (!mesh.layers.test(raycaster.layers)) continue;
      one.min.set(flat[at], flat[at + 1], flat[at + 2]);
      one.max.set(flat[at + 3], flat[at + 4], flat[at + 5]);
      if (flat[at] !== -Infinity && !one.containsPoint(origin) &&
          (!raycaster.ray.intersectBox(one, point) || origin.distanceToSquared(point) > farSquared)) continue;
      candidates.push(mesh);
    }
  }

  let steady = false;
  function nearest(origin, heading, far, selectPair) {
    raycaster.set(origin, heading);
    raycaster.far = far;
    const farSquared = far * far;
    try {
      if (steady && Number.isFinite(far)) gatherSteady(origin, heading, far);
      else for (const mesh of meshes) {
        if (!mesh.layers.test(raycaster.layers)) continue;
        const box = absoluteBounds(mesh);
        if (box && !box.containsPoint(origin) &&
            (!raycaster.ray.intersectBox(box, point) || origin.distanceToSquared(point) > farSquared)) continue;
        candidates.push(mesh);
      }
      raycaster.intersectObjects(candidates, false, hits);
      // Allow an acoustic floor probe to inspect the next mesh under paint
      // without recasting or exposing the reusable hits array.
      return selectPair ? selectPair(hits[0], hits[1]) : hits[0];
    } finally {
      candidates.length = hits.length = 0;
    }
  }
  // Only for work that moves no mesh between its rays.
  nearest.whileStill = task => {
    if (steady) return task();
    steady = true;
    steadyCount = -1;
    try { return task(); }
    finally { steady = false; }
  };
  return nearest;
}
