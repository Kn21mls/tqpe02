import { Box3, BufferGeometry, Group, Matrix4, Sphere, Vector3 } from 'three';

import {isInsert, roomInsert, fitRoomLeaf, isRoomLeaf, latchOf, roomAttachment, roomFrame, roomDoorFace, seedRoomDoors, mountRoomHandles} from './room-door-fit.js';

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

// Only the verified RC07 twin-leaf assembly adjoining the Values panel.
const pairedLeaves = new WeakMap();
const atriumLeaves = new WeakSet();
export const pairedRoomLeaf = hinge => pairedLeaves.get(hinge);
export const isPairedAtriumLeaf = hinge => atriumLeaves.has(hinge);
export function pairRoomDoors(a,b) { pairedLeaves.set(a,b); pairedLeaves.set(b,a); }
function fitPairedAtriumAssembly(model, leaves) {
  const panels = [];
  model.traverse(mesh => {
    if (mesh.isMesh && mesh.material?.name === 'values_panel') panels.push(mesh);
  });
  if (panels.length !== 1) return;
  panels[0].geometry.computeBoundingBox();
  const panel = panels[0].geometry.boundingBox.getCenter(new Vector3()).applyMatrix4(panels[0].matrixWorld);
  const candidates = leaves.map(({hinge}) => hinge).filter(hinge => {
    const bounds = hinge.userData.leafBounds;
    if (!bounds || bounds.max.x < .61 || bounds.max.x > .71) return false;
    const centre = hinge.localToWorld(bounds.getCenter(new Vector3()));
    return Math.abs(centre.y - panel.y) < .7 && centre.distanceTo(panel) < 3.45;
  });
  if (candidates.length !== 2) return;
  const [a,b] = candidates;
  const axis = hinge => new Vector3(1,0,0).transformDirection(hinge.matrixWorld);
  const common = axis(a);
  const delta = b.getWorldPosition(new Vector3()).sub(a.getWorldPosition(new Vector3()));
  if (common.dot(axis(b)) > -.98 || Math.abs(delta.y) > .04 || delta.length() < .98 || delta.length() > 1.55
      || Math.abs(delta.dot(common) - delta.length()) > .10) return;
  pairRoomDoors(a,b);
  atriumLeaves.add(a);
  atriumLeaves.add(b);
}

// `shut` lists the middles of doors that have a wall, the street or nothing behind them.
export function installDoors(model, {extended = false, room305 = false, shut = []} = {}) {
  // The v108 school names its new leaves and their hardware (tools/export-v108.py).
  const isFitting = name => room305 && name.startsWith('door_fit_108 · ');
  const isNamed = name => room305 && name.startsWith('door_108 · ');
  const isLeaf = name => name === 'door_oak' || (extended && ['kz_door_light', 'kz_door_wc'].includes(name)) || isNamed(name);
  const isHandle = name => name === 'stainless' || (extended && name === 'f3_brass_handle') || isFitting(name);
  const isPane = name => name === 'door_glass' || (room305 && (name === 'door_glass_insert' || name === 'glass' || name === 'f3 • f3_door_poster'));
  model.updateMatrixWorld(true);
  const sources = [];
  model.traverse(mesh => {
    if (mesh.isMesh && mesh.geometry.index &&
        (isLeaf(mesh.material.name) || isHandle(mesh.material.name) || isPane(mesh.material.name)
         || (room305 && isInsert(mesh.material.name))
         || (room305 && ['paper_notice', 'V54 • Печать на памятках'].includes(mesh.material.name)))) sources.push(mesh);
  });
  const parts = sources.flatMap(splitParts);
  const doors = new Map();
  const leaves = [], frames = [], faces = [], attachments = [];
  for (const part of parts) {
    if (!isLeaf(part.mesh.material.name)) continue;
    const height = part.bounds.clone().applyMatrix4(part.mesh.matrixWorld).getSize(new Vector3()).y;
    // NIS_v09 leaf panels are 2.05 m tall. The surrounding frames are taller.
    const world = horizontalPanelBounds(part);
    const width = world.bounds.max.x - world.bounds.min.x;
    const depth = world.bounds.max.z - world.bounds.min.z;
    const oak = part.mesh.material.name === 'door_oak';
    if (room305) {
      const frame = roomFrame(part, world);
      if (frame) frames.push(frame);
      if (!isRoomLeaf(world, isNamed(part.mesh.material.name))) {
        if (part.points.length === 4) faces.push({part, world});
        continue;
      }
      // Faces and edges of one new leaf may wear two materials: still one door.
      const twin = isNamed(part.mesh.material.name) && leaves.find(leaf => isNamed(leaf.part.mesh.material.name)
        && Math.abs(leaf.world.bounds.max.x - leaf.world.bounds.min.x - width) < .06
        && leaf.part.bounds.clone().applyMatrix4(leaf.part.mesh.matrixWorld).getCenter(new Vector3())
          .distanceTo(part.bounds.clone().applyMatrix4(part.mesh.matrixWorld).getCenter(new Vector3())) < .1);
      if (twin) {
        attachments.push({part, leaf:twin});
        continue;
      }
      if (shut.length) {
        const middle = part.bounds.getCenter(new Vector3()).applyMatrix4(part.mesh.matrixWorld);
        if (shut.some(([x, y, z]) => Math.hypot(middle.x - x, middle.y - y, middle.z - z) < .15)) continue;
      }
    } else if (oak ? Math.abs(height - 2.05) > .02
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
  for (const part of parts) {
    let leaf = room305 && isPane(part.mesh.material.name) ? roomAttachment(part, leaves) : leaves.find(({ part: panel }) => panel === part ||
      (part.mesh.material.name === 'door_glass' &&
        panel.mesh.matrixWorld.equals(part.mesh.matrixWorld) &&
        panel.bounds.clone().expandByScalar(2).containsBox(part.bounds)));
    if (isHandle(part.mesh.material.name)) {
      const bounds = part.bounds.clone().applyMatrix4(part.mesh.matrixWorld);
      const {x, y, z} = bounds.getSize(new Vector3());
      if (Math.max(x, z) > (extended ? .29 : .23) || y > (extended ? .22 : .13)) {
        // Closers, kick plates and notices travel with the leaf they are screwed to.
        if (isFitting(part.mesh.material.name) && (leaf = roomAttachment(part, leaves, .16))) {
          part.plate = true;
          attachments.push({part, leaf});
        }
        continue;
      }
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
      // Hinges and plates of the new doors must not decide which side the lever is on.
      if (isFitting(part.mesh.material.name)) {
        part.plate = !leaf || Math.max(x, z) < .07 || y > .1;
        leaf ??= roomAttachment(part, leaves, .16);
      }
    }
    if (!leaf && room305 && isInsert(part.mesh.material.name)) leaf = roomInsert(part, leaves);
    // Rails and edge strips of a new leaf are not panels themselves.
    if (!leaf && isNamed(part.mesh.material.name) && !attachments.some(entry => entry.part === part)) leaf = roomAttachment(part, leaves, .1);
    if (leaf) attachments.push({part, leaf});
  }

  for (const {part, world} of faces) {
    const face = roomDoorFace(part, world, leaves);
    if (face) attachments.push(face);
  }
  const align = [];
  for (const leaf of leaves) {
    const handle = attachments.find(entry => entry.leaf === leaf && !entry.part.plate && isHandle(entry.part.mesh.material.name));
    if (room305) {
      align.push(fitRoomLeaf(leaf, frames, handle?.part, latchOf(leaf, leaves, attachments)));
      continue;
    }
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
  function attach({part, leaf, align: fitFace}) {
    const mesh = part.mesh.clone(false);
    mesh.position.copy(leaf.hinge.position).negate();
    mesh.quaternion.identity();
    mesh.scale.setScalar(1);
    if (extended || room305) {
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
    fitFace?.(mesh);
    leaf.hinge.add(mesh);
    if (part === leaf.part && !room305) {
      mesh.updateMatrix();
      leaf.hinge.userData.leafBounds = part.bounds.clone().applyMatrix4(mesh.matrix);
    }
    doors.set(mesh, leaf.hinge);
    part.moved = true;
  }
  // Thirty screws and plates of one door are one draw, not thirty.
  const sets = new Map();
  for (const entry of attachments) {
    if (!isFitting(entry.part.mesh.material.name)) { attach(entry); continue; }
    const key = entry.part.mesh.uuid + entry.leaf.hinge.uuid;
    if (!sets.has(key)) sets.set(key, []);
    sets.get(key).push(entry);
  }
  for (const entries of sets.values()) {
    const [{part, leaf}] = entries, bounds = new Box3();
    for (const entry of entries) { bounds.union(entry.part.bounds); entry.part.moved = true; }
    attach({leaf, part:{mesh:part.mesh, bounds, triangles:entries.flatMap(entry => entry.part.triangles)}});
  }
  for (const close of align) close();
  if (room305) {
    model.updateMatrixWorld(true);
    const ink = parts.filter(part => part.mesh.material.name === 'V54 • Печать на памятках');
    // Recover an authored notice exported perpendicular to its closed leaf.
    // Require a unique geometric match; do not reparent nearby wall signs.
    for (const part of parts) {
      if (part.mesh.material.name !== 'paper_notice') continue;
      const vertices = part.points.map(point => point.clone().applyMatrix4(part.mesh.matrixWorld));
      const matches = [];
      for (const leaf of leaves) {
        const hinge = leaf.hinge, b = hinge.userData.leafBounds;
        if (!b || b.max.z - b.min.z > .15) continue;
        const local = new Box3().setFromPoints(vertices.map(point => hinge.worldToLocal(point.clone())));
        const c = local.getCenter(new Vector3()), width = local.max.z - local.min.z;
        if (local.min.y <= b.min.y + .003 || local.max.y >= b.max.y - .003
          || local.max.x - local.min.x > .011 || width < .18 || width > .26
          || c.x - width/2 <= b.min.x + .003 || c.x + width/2 >= b.max.x - .003
          || Math.abs(c.z) > .035) continue;
        matches.push({leaf, c, z:b.max.z});
      }
      if (matches.length !== 1) continue;
      const {leaf, c, z} = matches[0];
      const transform = new Matrix4().makeTranslation(c.x,c.y,z+.004)
        .multiply(new Matrix4().makeRotationY(Math.PI/2))
        .multiply(new Matrix4().makeTranslation(-c.x,-c.y,-c.z));
      const align = mesh => mesh.applyMatrix4(transform);
      const original = part.bounds.clone().applyMatrix4(part.mesh.matrixWorld).expandByScalar(.008);
      attach({part, leaf, align});
      for (const line of ink) {
        if (!line.moved && original.containsBox(line.bounds.clone().applyMatrix4(line.mesh.matrixWorld))) {
          attach({part:line, leaf, align});
        }
      }
    }
  }
  const movedMeshes = new Set(parts.filter(part => part.moved).map(part => part.mesh));
  for (const mesh of movedMeshes) {
    mesh.geometry = mesh.geometry.clone();
    mesh.geometry.setIndex(parts.filter(part => part.mesh === mesh && !part.moved)
      .flatMap(part => part.triangles));
  }
  if (room305) {
    mountRoomHandles(leaves, doors, isHandle);
    model.updateMatrixWorld(true);
    fitPairedAtriumAssembly(model, leaves);
    seedRoomDoors(roomDoorKeys(doors));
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

// A close and a reopen from the other side can fit between two snapshots.
// Preserve each authoritative sign, including the mirrored leaf of a pair.
export function syncSchoolDoorAngles(keys, swings, previous, doorsOpen) {
  const next = new Map(doorsOpen ?? []);
  for (const key of new Set([...next.keys(), ...(previous?.keys() ?? [])])) {
    const hinge = keys.get(key);
    if (!hinge || previous?.get(key) === next.get(key)) continue;
    swings.setSignedOpen(hinge, next.has(key), !previous, next.get(key));
  }
  return next;
}

// Keep the visible door and the raycast geometry on the same hinge throughout a swing.
export class DoorSwings {
  moving = new Map();

  constructor({independentAtrium = () => false} = {}) {
    this.independentAtrium = independentAtrium;
  }

  // The main runtime opts in only for local interaction. Keep the underlying
  // pair metadata intact for collision exports, navigation and old rooms.
  otherLeaf(hinge) {
    return isPairedAtriumLeaf(hinge) && this.independentAtrium()
      ? undefined : pairedRoomLeaf(hinge);
  }

  isOpen(hinge) {
    const other = this.otherLeaf(hinge);
    const leafOpen = (leaf, threshold) => {
      const swing = this.moving.get(leaf);
      return swing ? Boolean(swing.target) : Math.abs(leaf.rotation.y) > threshold;
    };
    if (other) return leafOpen(hinge, 1.35) && leafOpen(other, 1.35);
    return leafOpen(hinge, isPairedAtriumLeaf(hinge) ? 1.35 : hinge.userData.roomDoor ? .16 : 0);
  }

  toggle(hinge, direction = 1) {
    const other = this.otherLeaf(hinge);
    const open = !this.isOpen(hinge);
    this.setOpen(hinge, open, false, direction);
    if (other) this.setOpen(other, open, false, -direction);
  }

  setSignedOpen(hinge, open, immediate = false, direction = 1) {
    const target = Number(open);
    if (immediate) {
      this.moving.delete(hinge);
      hinge.rotation.y = target * Math.PI / 2 * (Math.sign(direction) || 1);
      hinge.updateMatrix();
      hinge.updateMatrixWorld(true);
      return;
    }
    // A door can reopen from the opposite side, even on legacy network maps.
    // Continue from the visible angle through zero, not from a shared open bit.
    const from = hinge.rotation.y;
    const to = target ? (Math.sign(direction) || 1) * Math.PI / 2 : 0;
    this.moving.set(hinge, {from, to, target, progress: 0,
      duration: Math.max(.15, .55 * Math.abs(to - from) / (Math.PI / 2))});
  }

  setOpen(hinge, open, immediate = false, direction = 1) {
    if (immediate || hinge.userData.roomDoor) return this.setSignedOpen(hinge, open, immediate, direction);
    const target = Number(open);
    const progress = this.moving.get(hinge)?.progress ?? (.5 - Math.sin(Math.asin(1 - 2 * Math.min(1, Math.abs(hinge.rotation.y) / (Math.PI / 2))) / 3));
    const side = Math.sign(hinge.rotation.y) || Math.sign(direction) || 1;
    this.moving.set(hinge, {progress, target, side});
  }

  update(seconds, reducedMotion, obstructed, onMove, onBlocked) {
    if (!this.moving.size) return false;
    for (const [hinge, swing] of this.moving) {
      if (swing.duration !== undefined) {
        const p = reducedMotion ? 1 : Math.min(1, swing.progress + seconds / swing.duration);
        const before = hinge.rotation.y;
        const next = p === 1 ? swing.to : swing.from + (swing.to - swing.from) * p*p*(3 - 2*p);
        // Check the whole swept arc, including instant reduced-motion swings.
        const length = hinge.userData.leafBounds.max.x;
        const steps = Math.max(1, Math.ceil(length * Math.abs(next - before) / .065));
        let blocked = false;
        for (let i = 1; i <= steps; i++) {
          const previous = hinge.rotation.y;
          hinge.rotation.y = i === steps ? next : before + (next - before) * i / steps;
          hinge.updateMatrix();
          hinge.updateMatrixWorld(true);
          if (!obstructed?.(hinge, previous)) continue;
          // Keep the last collision-free substep. Resetting to the start of
          // the frame makes a blocked leaf jump back, especially when reduced
          // motion attempts the full arc in a single update.
          hinge.rotation.y = previous;
          hinge.updateMatrix();
          hinge.updateMatrixWorld(true);
          if (!swing.moved && Math.abs(previous - before) > 1e-6) {
            swing.moved = true;
            onMove?.(hinge, Boolean(swing.target));
          }
          // A blocked close backs off on its original side.
          if (!swing.target && Math.abs(previous) < Math.PI / 2) {
            this.setOpen(hinge, true, false, previous || swing.from);
          } else this.moving.delete(hinge);
          onBlocked?.(hinge);
          blocked = true;
          break;
        }
        if (blocked) continue;
        swing.progress = p;
        if (p === 1) this.moving.delete(hinge);
        if (!swing.moved && Math.abs(next - before) > 1e-6) {
          swing.moved = true;
          onMove?.(hinge, Boolean(swing.target));
        }
        continue;
      }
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
