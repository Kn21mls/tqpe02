import {Box3, Vector3} from 'three';
import {MeshBVH} from 'three-mesh-bvh';

// A collision tree that is built when somebody first needs it. A round begins
// in one corner of the school, and most trees are of things far away from it.
const point = new Vector3(), epsilon = 1e-5;
const waiting = new WeakSet();

export class LateBounds {
  constructor(geometry) { this.geometry = geometry; waiting.add(this); }
  get tree() {
    if (!this.built) {
      this.built = new MeshBVH(this.geometry);
      waiting.delete(this);
    }
    return this.built;
  }
  // The searches first ask how large every thing is. That needs no tree.
  getBoundingBox(target) {
    if (!this.box) {
      const {index, attributes: {position}} = this.geometry, seen = new Uint8Array(position.count);
      this.box = new Box3();
      for (let i = 0; i < index.count; i++) {
        const vertex = index.getX(i);
        if (seen[vertex]) continue;
        seen[vertex] = 1;
        this.box.expandByPoint(point.fromBufferAttribute(position, vertex));
      }
      this.box.expandByScalar(epsilon);
    }
    return target.copy(this.box);
  }
  get indirect() { return false; }
  raycast(...ask) { return this.tree.raycast(...ask); }
  raycastFirst(...ask) { return this.tree.raycastFirst(...ask); }
  shapecast(...ask) { return this.tree.shapecast(...ask); }
  traverse(...ask) { return this.tree.traverse(...ask); }
  closestPointToPoint(...ask) { return this.tree.closestPointToPoint(...ask); }
}

export function postponeBoundsTrees(meshes) {
  for (const {geometry} of meshes) if (!geometry.boundsTree)
    // The library writes a missing list of corners itself, so do that at once.
    geometry.boundsTree = geometry.index ? new LateBounds(geometry) : new MeshBVH(geometry);
}

// The rest in the background, so that nobody meets a pause later on.
export async function finishBoundsTrees(meshes, share, going = () => true) {
  for (const {geometry} of [...meshes]) {
    const late = geometry.boundsTree;
    if (!waiting.has(late)) continue;
    await share();
    if (!going()) return;
    late.tree;
  }
}
