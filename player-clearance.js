import {Box3, Line3, Matrix4, Vector3} from "three";
import {ExtendedTriangle} from "three-mesh-bvh";

// RC07's legacy foot/eye rays miss furniture edges and horizontal rail bars.
export function playerSweepHeights(eye, flight) {
  return flight
    ? [.07, .40, .72, .78, .92, 1.08, eye + .055].filter(y => y <= eye + .055)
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
  const cache = new WeakMap(), batches = new WeakMap();
  const instance = new Matrix4();
  const body = new Line3(), bounds = new Box3(), envelope = new Box3(), local = new Box3();
  const tri = new ExtendedTriangle(), candidates = [];
  const onSurface = new Vector3(), onBody = new Vector3(), push = new Vector3();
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
      if (!tree || mesh.isSkinnedMesh || !mesh.layers.isEnabled(0)) continue;
      if (mesh.isInstancedMesh) {
        const version = mesh.instanceMatrix.version;
        let batch = batches.get(mesh);
        if (!batch || batch.tree !== tree || batch.version !== version ||
            batch.count !== mesh.count || !batch.matrix.equals(mesh.matrixWorld)) {
          batch = {tree,version,count:mesh.count,matrix:mesh.matrixWorld.clone(),box:new Box3(), entries:[]};
          const geometryBox = tree.getBoundingBox(new Box3());
          for (let i=0;i<mesh.count;i++) {
            mesh.getMatrixAt(i,instance);
            const matrix = batch.matrix.clone().multiply(instance);
            if (Math.abs(matrix.determinant()) < 1e-10) continue;
            const box = geometryBox.clone().applyMatrix4(matrix);
            batch.box.union(box);
            batch.entries.push({tree,matrix,inverse:matrix.clone().invert(),box});
          }
          batches.set(mesh,batch);
        }
        if (envelope.intersectsBox(batch.box)) {
          for (const entry of batch.entries) if (envelope.intersectsBox(entry.box)) candidates.push(entry);
        }
        continue;
      }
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
  // How far the spine of the body is from the nearest surface, up to its radius.
  // `push` is then the way from that surface to the body.
  function clearance(x, y, z, eye, bottomInset) {
    push.set(0, 0, 0);
    positionBody(x, y, z, eye, bottomInset);
    let nearest = inside;
    for (const entry of candidates) {
      if (!bounds.intersectsBox(entry.box)) continue;
      local.copy(bounds).applyMatrix4(entry.inverse);
      entry.tree.shapecast({
        intersectsBounds: box => local.intersectsBox(box),
        intersectsTriangle: source => {
          tri.a.copy(source.a).applyMatrix4(entry.matrix);
          tri.b.copy(source.b).applyMatrix4(entry.matrix);
          tri.c.copy(source.c).applyMatrix4(entry.matrix);
          tri.needsUpdate = true;
          const distance = tri.closestPointToSegment(body, onSurface, onBody);
          if (distance < nearest) { nearest = distance; push.subVectors(onBody, onSurface); }
          return false;
        },
      });
    }
    return nearest;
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
    const at = (test, f) => test(position.x + dx*f, position.y + dy*f, position.z + dz*f, eye, bottomInset);
    // A body that already brushes a wall used to be refused every direction and
    // stood there for good. It may leave or slide along, never press deeper.
    const depth = at(overlaps, 0) ? at(clearance, 0) - .0005 : null;
    const blocked = f => at(overlaps, f) && (depth === null || at(clearance, f) < depth);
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
  // The level direction away from what a move of (dx, dz) ran into, or null.
  sweep.wallNormal = (position, eye, dx, dz, bottomInset = 0) => {
    positionBody(position.x + dx, position.y, position.z + dz, eye, bottomInset);
    envelope.copy(bounds);
    collect();
    clearance(position.x + dx, position.y, position.z + dz, eye, bottomInset);
    push.y = 0;
    return push.lengthSq() > 1e-6 ? push.normalize() : null;
  };
  sweep.isClear = (position, eye) => {
    positionBody(position.x, position.y, position.z, eye, 0);
    envelope.copy(bounds);
    collect();
    return !overlaps(position.x, position.y, position.z, eye, 0);
  };
  return sweep;
}
