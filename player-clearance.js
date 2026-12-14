import {Box3, Line3} from "three";
import {ExtendedTriangle} from "three-mesh-bvh";

// RC07's legacy foot/eye rays miss furniture edges and horizontal rail bars.
export function playerSweepHeights(eye, flight) {
  return flight
    ? [.07, .22, .40, .57, .72, .78, .92, 1.05, 1.08, 1.18, 1.33, 1.48, eye + .055].filter(y => y <= eye + .055)
    : [.10, .72, .78, eye * .56, 1.03, 1.08, 1.12, eye + .055].filter(y => y <= eye + .055);
}

// A five-point footprint for horizontal surfaces with diagonal samples for edges.
// The padding is measured from the actual head/feet, not the camera pivot.
export function makeFlightClearance(probe, up, down, radius, hit) {
  const diag = radius * Math.SQRT1_2;
  const offsets = [[0,0], [radius,0], [-radius,0], [0,radius], [0,-radius],
    [diag,diag], [-diag,diag], [diag,-diag], [-diag,-diag]];
  return (position, eye, delta) => {
    if (!delta || !Number.isFinite(delta)) return 0;
    const rising = delta > 0;
    const skin = rising ? .12 : .035;
    const start = rising ? position.y : position.y - eye + skin;
    const padding = rising ? skin : skin * 2;
    let allowed = Math.abs(delta);
    for (const [x,z] of offsets) {
      probe.set(position.x + x, start, position.z + z);
      const contact = hit(probe, rising ? up : down, allowed + padding);
      if (!contact) continue;
      const distance = Number.isFinite(contact.distance) ? contact.distance : 0;
      allowed = Math.min(allowed, Math.max(0, distance - padding));
      if (!allowed) break;
    }
    return rising ? allowed : -allowed;
  };
}

// Continuous-height body check for thin geometry between the horizontal rays.
// Cache transformed bounds for static BVHs; transform only nearby triangles.
export function makeFlightMeshSweep(meshes, radius) {
  const cache = new WeakMap();
  const body = new Line3(), bounds = new Box3(), envelope = new Box3(), local = new Box3();
  const tri = new ExtendedTriangle(), candidates = [];
  const inside = radius - .006;
  function positionBody(x, y, z, eye, bottomInset) {
    body.start.set(x, y - eye + radius + .035 + bottomInset, z);
    body.end.set(x, Math.max(body.start.y, y + .11 - radius), z);
    bounds.setFromPoints([body.start, body.end]).expandByScalar(radius);
  }
  function collect() {
    candidates.length = 0;
    for (const mesh of meshes) {
      const tree = mesh.geometry?.boundsTree;
      // Instances are covered by the existing ray path. Don't treat all
      // instances as a single object at the batching transform.
      if (!tree || mesh.isInstancedMesh || mesh.isSkinnedMesh || !mesh.layers.isEnabled(0)) continue;
      let entry = cache.get(mesh);
      if (!entry || entry.tree !== tree || !entry.matrix.equals(mesh.matrixWorld)) {
        entry = {tree, matrix: mesh.matrixWorld.clone(), inverse: mesh.matrixWorld.clone().invert(),
          box: tree.getBoundingBox(new Box3()).applyMatrix4(mesh.matrixWorld)};
        cache.set(mesh, entry);
      }
      if (envelope.intersectsBox(entry.box)) candidates.push(entry);
    }
  }
  function overlaps(x, y, z, eye, bottomInset) {
    positionBody(x, y, z, eye, bottomInset);
    for (const entry of candidates) {
      if (!bounds.intersectsBox(entry.box)) continue;
      local.copy(bounds).applyMatrix4(entry.inverse);
      if (entry.tree.shapecast({
        intersectsBounds: box => local.intersectsBox(box),
        intersectsTriangle: source => {
          tri.a.copy(source.a).applyMatrix4(entry.matrix);
          tri.b.copy(source.b).applyMatrix4(entry.matrix);
          tri.c.copy(source.c).applyMatrix4(entry.matrix);
          tri.needsUpdate = true;
          return tri.closestPointToSegment(body) < inside;
        },
      })) return true;
    }
    return false;
  }
  const sweep = (position, eye, dx, dy, dz, bottomInset = 0) => {
    const length = Math.hypot(dx,dy,dz);
    if (!length || !Number.isFinite(length)) return 0;
    positionBody(position.x,position.y,position.z,eye,bottomInset);
    envelope.copy(bounds);
    positionBody(position.x+dx,position.y+dy,position.z+dz,eye,bottomInset);
    envelope.union(bounds);
    collect();
    if (!candidates.length) return 1;
    const steps = Math.ceil(length / .14);
    const blocked = f => overlaps(position.x + dx*f, position.y + dy*f, position.z + dz*f, eye, bottomInset);
    let safe = 0;
    for (let i=1;i<=steps;i++) {
      const next = i/steps;
      if (!blocked(next)) { safe = next; continue; }
      let bad = next;
      for (let j=0;j<5;j++) {
        const mid = (safe+bad)*.5;
        if (blocked(mid)) bad = mid;
        else safe = mid;
      }
      return safe;
    }
    return 1;
  };
  sweep.isClear = (position, eye) => {
    positionBody(position.x, position.y, position.z, eye, 0);
    envelope.copy(bounds);
    collect();
    return !overlaps(position.x, position.y, position.z, eye, 0);
  };
  return sweep;
}
