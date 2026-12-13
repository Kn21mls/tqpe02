import { Box3, BufferGeometry, Group, Matrix4, Sphere, Vector3 } from 'three';

// The packed scene merges objects by material. Recover separate parts by
// joining triangles at equal positions, including across normal seams.
export function splitParts(mesh) {
  const geometry = mesh.geometry;
  const positions = geometry.attributes.position;
  const index = geometry.index;
  const parent = new Map();
  const keys = Array.from({ length: positions.count }, (_, i) =>
    [positions.getX(i), positions.getY(i), positions.getZ(i)].join(','));
  function root(key) {
    while (parent.has(key)) key = parent.get(key);
    return key;
  }
  for (let i = 0; i < index.count; i += 3) {
    const first = root(keys[index.getX(i)]);
    for (const offset of [1, 2]) {
      const other = root(keys[index.getX(i + offset)]);
      if (other !== first) parent.set(other, first);
    }
  }
  const indices = new Map();
  for (let i = 0; i < index.count; i += 3) {
    const key = root(keys[index.getX(i)]);
    if (!indices.has(key)) indices.set(key, []);
    indices.get(key).push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  }
  return Array.from(indices.values(), triangles => {
    const bounds = new Box3();
    const points = Array.from(new Set(triangles), i =>
      new Vector3().fromBufferAttribute(positions, i));
    bounds.setFromPoints(points);
    return { mesh, triangles, points, bounds };
  });
}

function horizontalPanelBounds(part) {
  const points = part.points.map(point => point.clone().applyMatrix4(part.mesh.matrixWorld));
  const center = points.reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(points.length);
  let xx = 0, zz = 0, xz = 0;
  for (const point of points) {
    const x = point.x - center.x, z = point.z - center.z;
    xx += x * x;
    zz += z * z;
    xz += x * z;
  }
  const angle = Math.atan2(2 * xz, xx - zz) / 2;
  const axis = new Vector3(Math.cos(angle), 0, Math.sin(angle));
  const normal = new Vector3(-axis.z, 0, axis.x);
  const bounds = new Box3().setFromPoints(points.map(point =>
    new Vector3(point.dot(axis), point.y, point.dot(normal))
  ));
  return {axis, normal, bounds};
}

export function installDoors(model, {extended = false} = {}) {
  const isLeaf = name => name === 'door_oak' || (extended && ['kz_door_light', 'kz_door_wc'].includes(name));
  const isHandle = name => name === 'stainless' || (extended && name === 'f3_brass_handle');
  model.updateMatrixWorld(true);
  const sources = [];
  model.traverse(mesh => {
    if (mesh.isMesh && mesh.geometry.index &&
        (isLeaf(mesh.material.name) || isHandle(mesh.material.name) || mesh.material.name === 'door_glass')) sources.push(mesh);
  });
  const parts = sources.flatMap(splitParts);
  const doors = new Map();
  const leaves = [];
  for (const part of parts) {
    if (!isLeaf(part.mesh.material.name)) continue;
    const height = part.bounds.clone().applyMatrix4(part.mesh.matrixWorld).getSize(new Vector3()).y;
    // NIS_v09 leaf panels are 2.05 m tall. The surrounding frames are taller.
    const world = horizontalPanelBounds(part);
    const width = world.bounds.max.x - world.bounds.min.x;
    const depth = world.bounds.max.z - world.bounds.min.z;
    const oak = part.mesh.material.name === 'door_oak';
    if (oak ? Math.abs(height - 2.05) > .02
      : height < 1.8 || height > 2.26 || width < .53 || width > 1.8 || depth > .28) continue;
    const [a, b] = part.points.reduce(([left, right], point) =>
      [point.x < left.x ? point : left, point.x > right.x ? point : right],
    [part.points[0], part.points[0]]);
    const axis = part.bounds.getSize(new Vector3());
    const pivot = axis.x >= axis.z ? a : part.points.reduce((end, point) =>
      point.z < end.z ? point : end, b);
    const hinge = new Group();
    part.mesh.add(hinge);
    hinge.position.copy(pivot);
    leaves.push({ part, hinge, world });
  }
  const projected = new Vector3();
  const attachments = [];
  for (const part of parts) {
    let leaf = leaves.find(({ part: panel }) => panel === part ||
      (part.mesh.material.name === 'door_glass' &&
        panel.mesh.matrixWorld.equals(part.mesh.matrixWorld) &&
        panel.bounds.clone().expandByScalar(2).containsBox(part.bounds)));
    if (isHandle(part.mesh.material.name)) {
      const bounds = part.bounds.clone().applyMatrix4(part.mesh.matrixWorld);
      const {x, y, z} = bounds.getSize(new Vector3());
      if (Math.max(x, z) > (extended ? .29 : .23) || y > (extended ? .22 : .13)) continue;
      const center = bounds.getCenter(new Vector3());
      let bestDistance = extended ? .17 : .2;
      for (const candidate of leaves) {
        if (!extended && !candidate.part.mesh.matrixWorld.equals(part.mesh.matrixWorld)) continue;
        const {axis, normal, bounds} = candidate.world;
        const height = center.y - bounds.min.y;
        if (height < (extended ? .78 : .86) || height > (extended ? 1.23 : 1.12)) continue;
        projected.set(center.dot(axis), center.y, center.dot(normal));
        // Compare to the panel's real horizontal axes; diagonal doors have heavily
        // overlapping world-aligned boxes, especially across double leaves.
        const edge = Math.min(projected.x - bounds.min.x, bounds.max.x - projected.x);
        const distance = bounds.distanceToPoint(projected) + Math.abs(edge - 0.08) * 0.25;
        if (distance >= bestDistance) continue;
        bestDistance = distance;
        leaf = candidate;
      }
    }
    if (leaf) attachments.push({part, leaf});
  }

  for (const leaf of leaves) {
    const handle = attachments.find(entry => entry.leaf === leaf && isHandle(entry.part.mesh.material.name));
    if (!handle) continue;
    const {axis, normal, bounds} = leaf.world;
    const handleAlong = handle.part.bounds.getCenter(projected).applyMatrix4(handle.part.mesh.matrixWorld).dot(axis);
    const midpoint = bounds.getCenter(projected);
    const hingeAlong = handleAlong < midpoint.x ? bounds.max.x : bounds.min.x;
    const worldPivot = axis.clone().multiplyScalar(hingeAlong).addScaledVector(normal, midpoint.z);
    worldPivot.y = bounds.min.y;
    leaf.hinge.position.copy(leaf.part.mesh.worldToLocal(worldPivot));
  }

  const transform = new Matrix4();
  for (const {part, leaf} of attachments) {
    const mesh = part.mesh.clone(false);
    mesh.position.copy(leaf.hinge.position).negate();
    mesh.quaternion.identity();
    mesh.scale.setScalar(1);
    if (extended) {
      leaf.hinge.updateWorldMatrix(true, false);
      transform.copy(leaf.hinge.matrixWorld).invert().multiply(part.mesh.matrixWorld);
      transform.decompose(mesh.position, mesh.quaternion, mesh.scale);
    }
    mesh.geometry = new BufferGeometry();
    for (const [name, attribute] of Object.entries(part.mesh.geometry.attributes)) {
      mesh.geometry.setAttribute(name, attribute);
    }
    mesh.geometry.setIndex(part.triangles);
    // Attributes are shared with the packed whole-school material. Three's
    // default sphere scans every position, including all other doors; cull this
    // part with the bounds of the vertices it actually indexes.
    mesh.geometry.boundingSphere = part.bounds.getBoundingSphere(new Sphere());
    leaf.hinge.add(mesh);
    if (part === leaf.part) {
      mesh.updateMatrix();
      leaf.hinge.userData.leafBounds = part.bounds.clone().applyMatrix4(mesh.matrix);
    }
    doors.set(mesh, leaf.hinge);
    part.moved = true;
  }
  const movedMeshes = new Set(parts.filter(part => part.moved).map(part => part.mesh));
  for (const mesh of movedMeshes) {
    mesh.geometry = mesh.geometry.clone();
    mesh.geometry.setIndex(parts.filter(part => part.mesh === mesh && !part.moved)
      .flatMap(part => part.triangles));
  }
  model.updateMatrixWorld(true);
  return doors;
}

// This is attached to the same exported map version on the server and clients.
export function roomDoorKeys(doors) {
  const point = new Vector3();
  return new Map([...new Set(doors.values())].map(hinge => {
    hinge.getWorldPosition(point);
    return [point.toArray().map(value => Math.round(value * 100)).join(':'), hinge];
  }));
}

// Keep the visible door and the raycast geometry on the same hinge throughout a swing.
export class DoorSwings {
  moving = new Map();

  toggle(hinge, direction = 1) {
    const target = this.moving.get(hinge)?.target ?? Number(hinge.rotation.y !== 0);
    this.setOpen(hinge, !target, false, direction);
  }

  setOpen(hinge, open, immediate = false, direction = 1) {
    const target = Number(open);
    if (immediate) {
      this.moving.delete(hinge);
      hinge.rotation.y = target * Math.PI / 2 * (Math.sign(direction) || 1);
      hinge.updateMatrix();
      hinge.updateMatrixWorld(true);
      return;
    }
    const progress = this.moving.get(hinge)?.progress ?? (.5 - Math.sin(Math.asin(1 - 2 * Math.min(1, Math.abs(hinge.rotation.y) / (Math.PI / 2))) / 3));
    const side = Math.sign(hinge.rotation.y) || Math.sign(direction) || 1;
    this.moving.set(hinge, {progress, target, side});
  }

  update(seconds, reducedMotion, obstructed, onMove) {
    if (!this.moving.size) return false;
    for (const [hinge, swing] of this.moving) {
      const step = reducedMotion ? 1 : seconds / 0.55;
      const p = swing.target ? Math.min(1, swing.progress + step) : Math.max(0, swing.progress - step);
      const before = hinge.rotation.y;
      hinge.rotation.y = swing.side * (Math.PI / 2) * p * p * (3 - 2 * p);
      hinge.updateMatrix();
      hinge.updateMatrixWorld(true);
      if (obstructed?.(hinge)) {
        hinge.rotation.y = before;
        hinge.updateMatrix();
        hinge.updateMatrixWorld(true);
        this.moving.delete(hinge);
        continue;
      }
      swing.progress = p;
      if (p === swing.target) this.moving.delete(hinge);
      if (!swing.moved && Math.abs(hinge.rotation.y - before) > 1e-6) {
        swing.moved = true;
        onMove?.(hinge, Boolean(swing.target));
      }
    }
    return true;
  }
}
