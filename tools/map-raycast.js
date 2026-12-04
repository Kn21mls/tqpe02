import {BackSide, BufferAttribute, BufferGeometry, DoubleSide, FrontSide, Ray, Vector3} from 'three';
import {MeshBVH} from 'three-mesh-bvh';

// One BVH over every static map triangle in world space. Offline tools raycast the
// whole school hundreds of thousands of times; testing ~4000 meshes one by one is far
// too slow. Hits carry `object.material.name` like a three.js Raycaster hit, so the
// same callers (panel sites look for wall materials) work with both.
export function mergedRaycaster(meshes, keep = () => true) {
  const positions = [], indices = [], names = [];
  const point = new Vector3();
  for (const mesh of meshes) {
    if (mesh.isInstancedMesh || mesh.isSkinnedMesh || !keep(mesh)) continue;
    const geometry = mesh.geometry;
    const attribute = geometry.attributes.position;
    const index = geometry.index;
    const base = positions.length / 3;
    for (let i = 0; i < attribute.count; i++) {
      point.fromBufferAttribute(attribute, i).applyMatrix4(mesh.matrixWorld);
      positions.push(point.x, point.y, point.z);
    }
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const ranges = Array.isArray(mesh.material) && geometry.groups.length ? geometry.groups
      : [{start: 0, count: index ? index.count : attribute.count, materialIndex: 0}];
    const mirrored = mesh.matrixWorld.determinant() < 0;
    for (const range of ranges) {
      const material = materials[range.materialIndex] ?? materials[0];
      const doubleSided = material.side === DoubleSide || material.side === BackSide;
      for (let i = range.start; i + 2 < range.start + range.count; i += 3) {
        const a = base + (index ? index.getX(i) : i);
        const b = base + (index ? index.getX(i + 1) : i + 1);
        const c = base + (index ? index.getX(i + 2) : i + 2);
        indices.push(a, mirrored ? c : b, mirrored ? b : c);
        names.push(material.name);
        if (doubleSided) {
          indices.push(a, mirrored ? b : c, mirrored ? c : b);
          names.push(material.name);
        }
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(Float32Array.from(positions), 3));
  geometry.setIndex(new BufferAttribute(Uint32Array.from(indices), 1));
  // indirect keeps the index buffer in triangle order, so faceIndex still maps to `names`.
  const tree = new MeshBVH(geometry, {indirect: true, maxDepth: 64});
  const ray = new Ray();
  return function hit(origin, direction, distance) {
    ray.origin.copy(origin);
    ray.direction.copy(direction);
    const result = tree.raycastFirst(ray, FrontSide, 0, distance);
    if (result) result.object = {material: {name: names[result.faceIndex]}};
    return result;
  };
}
