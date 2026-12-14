import {Box3, Matrix4, Vector3} from 'three';
import {acceleratedRaycast} from 'three-mesh-bvh';

const boundsEpsilon = 1e-6;

// Cache an enclosing world AABB only for ordinary BVH-backed meshes. Door and
// furniture transforms and geometry versions are rechecked; instancing,
// skinning and morphs stay on Three’s own path.
export function createNearestHit(raycaster, meshes) {
  const cache = new WeakMap();
  const candidates = [], hits = [];
  const point = new Vector3();
  const local = new Box3();
  function absoluteBounds(mesh) {
    const {geometry, matrixWorld} = mesh;
    if (mesh.raycast !== acceleratedRaycast || !geometry?.boundsTree ||
        mesh.isInstancedMesh || mesh.isSkinnedMesh || mesh.morphTargetInfluences) return null;
    const position = geometry.attributes.position;
    if (!position) return null;
    const version = position.isInterleavedBufferAttribute ? position.data.version : position.version;
    let entry = cache.get(mesh);
    if (!entry) {
      entry = {box: new Box3(), matrix: new Matrix4(), geometry: null};
      cache.set(mesh, entry);
    }
    const changed = entry.geometry !== geometry || entry.position !== position ||
      entry.positionVersion !== version || entry.bvh !== geometry.boundsTree;
    if (changed || !entry.matrix.equals(matrixWorld)) {
      entry.geometry = geometry;
      entry.position = position;
      entry.positionVersion = version;
      entry.bvh = geometry.boundsTree;
      entry.matrix.copy(matrixWorld);
      geometry.boundsTree.getBoundingBox(local);
      // Expand for roundoff through a scaled/rotated transform, never inward.
      entry.box.copy(local).applyMatrix4(matrixWorld).expandByScalar(boundsEpsilon);
    }
    return entry.box;
  }
  return (origin, heading, far, selectPair) => {
    raycaster.set(origin, heading);
    raycaster.far = far;
    const farSquared = far * far;
    try {
      for (const mesh of meshes) {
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
  };
}
