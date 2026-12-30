import {Box3, CylinderGeometry, Group, Mesh, Vector3} from 'three';

// RC07 baked some doors at an angle and exported several jambs in the
// *same* material as the leaf. Classify by the oriented section, not an
// axis-aligned box (a 4 cm diagonal panel looks 60 cm thick in world space).
export function isRoomLeaf({bounds}, named = false) {
  const {x:width, y:height, z:depth} = bounds.getSize(new Vector3());
  // A leaf the export already names needs no guess, only a plausible panel.
  if (named) return width >= .3 && width <= 1.5 && depth <= .09 && height >= 1.8 && height <= 2.35;
  return width >= .5 && width <= 1.4 && depth >= .025 && depth <= .075 &&
    ((height >= 1.95 && height <= 2.06) || Math.abs(height - 2.80) < .015);
}

function worldCentre({axis, normal, bounds}) {
  const centre = bounds.getCenter(new Vector3());
  return axis.clone().multiplyScalar(centre.x).addScaledVector(normal, centre.z).setY(centre.y);
}

export function roomFrame(part, world) {
  const {bounds, axis} = world;
  const {x:width, y:height, z:depth} = bounds.getSize(new Vector3());
  if (width < .5 || width > 1.6 || depth < .09 || depth > .28) return;
  const lintel = height > .04 && height < .12;
  if (!lintel && (height < 2 || height > 3)) return;
  return {part, axis, width, lintel, centre: worldCentre(world), top:bounds.max.y};
}

export function roomAttachment(part, leaves, reach = .065) {
  // The third-floor pane is exported as ordinary window glass. Only the
  // 12 × 85 cm inserts in the panels should move; leave actual windows alone.
  if (part.mesh.material.name === 'glass') {
    const size = part.bounds.clone().applyMatrix4(part.mesh.matrixWorld).getSize(new Vector3());
    if (Math.abs(size.y - .85) > .01 || Math.max(size.x, size.z) > .16) return;
  }
  const centre = part.bounds.getCenter(new Vector3()).applyMatrix4(part.mesh.matrixWorld);
  let best = reach, owner;
  for (const leaf of leaves) {
    const {axis, normal, bounds} = leaf.world;
    const point = new Vector3(centre.dot(axis), centre.y, centre.dot(normal));
    const distance = bounds.distanceToPoint(point);
    if (distance >= best) continue;
    best = distance;
    owner = leaf;
  }
  return owner;
}

// The little window of a new leaf: its beads, its pane and what glows behind it.
// They wear materials that frames and windows use too, so only a piece that
// lies inside the leaf, clear of its edges, belongs to it.
export const isInsert = name => /^(glass$|V104 • (Дуб (холл|светлый) рама|Свет за дверью))/.test(name);
export function roomInsert(part, leaves) {
  const point = new Vector3();
  return leaves.find(({part: panel, world: {axis, normal, bounds}}) => panel.mesh.material.name.startsWith('door_108 · ')
    && part.points.every(vertex => {
      point.copy(vertex).applyMatrix4(part.mesh.matrixWorld);
      const along = point.dot(axis), across = point.dot(normal);
      return along > bounds.min.x + .04 && along < bounds.max.x - .04 && point.y > bounds.min.y + .04 && point.y < bounds.max.y - .04
        && across > bounds.min.z - .05 && across < bounds.max.z + .05;
    }));
}

// Glass doors have push bars and tall grips, not levers. The other leaf of a
// closed pair tells which end of a new leaf opens, or else its grip does.
export function latchOf(leaf, leaves, attachments) {
  const {part, world: {axis, normal, bounds}} = leaf;
  if (!part.mesh.material.name.startsWith('door_108 · ')) return 0;
  const centre = worldCentre(leaf.world), width = bounds.max.x - bounds.min.x;
  for (const {world} of leaves) {
    const way = worldCentre(world).sub(centre), along = way.dot(axis);
    const gap = Math.abs(along) - (width + world.bounds.max.x - world.bounds.min.x) / 2;
    if (Math.abs(gap) < .05 && Math.abs(way.y) < .05 && Math.abs(way.dot(normal)) < .05 && Math.abs(world.axis.dot(axis)) > .98) return Math.sign(along);
  }
  for (const {part: piece, leaf: owner} of attachments) {
    if (owner !== leaf || !piece.plate) continue;
    const box = piece.bounds.clone().applyMatrix4(piece.mesh.matrixWorld), height = box.max.y - box.min.y;
    const along = box.getCenter(new Vector3()).sub(centre).dot(axis);
    if (height > .24 && height < .6 && Math.abs(along) > width * .25) return Math.sign(along);
  }
  return 0;
}

// Return the closed pose of the frame, keeping a separate dynamic hinge with
// an exact zero resting angle. Its +X runs to the latch. This same frame
// serves Three's raycasts, the player capsule, and the Rapier furniture test.
export function fitRoomLeaf(leaf, frames, handle, latchSide = 0) {
  const {hinge, part, world} = leaf;
  const {axis, bounds} = world;
  const width = bounds.max.x - bounds.min.x;
  const centre = worldCentre(world).setY(bounds.min.y);
  const handleAlong = latchSide || handle && handle.bounds.getCenter(new Vector3())
    .applyMatrix4(handle.mesh.matrixWorld).sub(centre).dot(axis);
  let best = Infinity, end = handleAlong < 0 ? -1 : 1, match;
  // Find the jamb the hinge is on, including the two leaves of double doors.
  for (const frame of frames) {
    if (frame.part.mesh.material !== part.mesh.material) continue;
    const gap = frame.top - bounds.max.y;
    if (gap < .015 || gap > .2) continue;
    const double = frame.width > width * 1.65;
    const slack = frame.width - width * (double ? 2 : 1);
    if (slack < -.035 || slack > .32) continue;
    for (const sign of [-1, 1]) {
      if (handleAlong && Math.sign(handleAlong) !== sign) continue;
      const pivot = centre.clone().addScaledVector(axis, -sign * width / 2);
      const offset = frame.centre.clone().sub(pivot).setY(0);
      const along = offset.dot(frame.axis);
      const target = frame.axis.clone().multiplyScalar(Math.sign(along) || 1);
      const length = double ? width : width / 2;
      const error = offset.addScaledVector(target, -length).length();
      if (error > .15 || error >= best) continue;
      best = error;
      end = sign;
      match = {frame, target, length};
    }
  }
  const latch = axis.clone().multiplyScalar(end);
  const pivot = centre.clone().addScaledVector(latch, -width / 2);
  const rest = new Group();
  const parent = hinge.parent;
  parent.add(rest);
  rest.position.copy(parent.worldToLocal(pivot.clone()));
  const orient = dir => -Math.atan2(dir.z,dir.x);
  rest.rotation.y = orient(latch);
  rest.add(hinge);
  hinge.position.set(0,0,0);
  const radius = (bounds.max.z - bounds.min.z) / 2;
  hinge.userData.leafBounds = bounds.clone().set(
    new Vector3(0, 0, -radius), new Vector3(width, bounds.max.y - bounds.min.y, radius));
  hinge.userData.roomDoor = true;
  // Match an authored opening to its jamb after all its hardware is attached.
  // Do not move already flush leaves or infer a wall from an unmatched mesh.
  return () => {
    if (!match || latch.dot(match.target) > .9998) return;
    rest.rotation.y = orient(match.target);
    if (match.frame.lintel) {
      const target = match.frame.centre.clone().setY(pivot.y).addScaledVector(match.target, -match.length);
      rest.position.copy(parent.worldToLocal(target));
    }
    rest.updateMatrix();
  };
}

// The two first-floor double leaves were exported with their broad faces
// detached and perpendicular to the thin edge shell. Recover the actual faces
// from the packed mesh so neither their textures nor their UVs are lost.
export function roomDoorFace(part, world, leaves) {
  const size = world.bounds.getSize(new Vector3());
  if (part.points.length !== 4 || size.z > .002 || Math.abs(size.y - 2.05) > .01) return;
  const centre = worldCentre(world);
  let best = .52, owner;
  for (const leaf of leaves) {
    if (leaf.part.mesh !== part.mesh || leaf.part.points.length !== 16) continue;
    const width = leaf.world.bounds.max.x - leaf.world.bounds.min.x;
    const distance = worldCentre(leaf.world).distanceTo(centre);
    if (distance >= best || Math.abs(width - size.x) > .01) continue;
    best = distance;
    owner = leaf;
  }
  if (!owner) return;
  const align = mesh => {
    const box = owner.hinge.userData.leafBounds;
    const axis = world.axis.clone().transformDirection(owner.hinge.matrixWorld.clone().invert());
    mesh.rotateOnWorldAxis(new Vector3(0,1,0), Math.atan2(axis.z, axis.x));
    const normal = new Vector3().fromBufferAttribute(mesh.geometry.attributes.normal, part.triangles[0])
      .applyQuaternion(mesh.quaternion);
    mesh.position.set(box.max.x / 2, box.max.y / 2, Math.sign(normal.z) * box.max.z)
      .sub(part.bounds.getCenter(new Vector3()).multiply(mesh.scale).applyQuaternion(mesh.quaternion));
  };
  return {leaf:owner, part, align};
}

// Intentionally sparse cracks, keyed to real RC07 jambs. No randomisation on
// reload, no ajar exception in the regular shared world.
const cracks = new Map([['1414:361:1897', 7], ['2704:361:3184', -6], ['3327:766:3798', 8]]);
export function seedRoomDoors(keys) {
  for (const [key, degrees] of cracks) {
    const hinge = keys.get(key);
    if (!hinge) continue;
    hinge.rotation.y = hinge.userData.defaultAngle = degrees * Math.PI / 180;
    hinge.updateMatrix();
  }
}

function gapSq(bounds, x, z) {
  const dx = Math.max(bounds.min.x - x, 0, x - bounds.max.x);
  const dz = Math.max(bounds.min.z - z, 0, z - bounds.max.z);
  return dx * dx + dz * dz;
}

// Test the oriented panel in its own coordinates. Allow an initial contact
// to separate (the player may be pressed right against the latch).
export function roomDoorTouches(hinge, position, eye, radius, previousAngle) {
  const box = hinge.userData.leafBounds;
  const p = hinge.worldToLocal(position.clone());
  if (p.y + .055 < box.min.y || p.y - eye > box.max.y) return false;
  const now = gapSq(box, p.x, p.z);
  if (now >= (radius + .012) ** 2) return false;
  const delta = hinge.rotation.y - previousAngle;
  const c = Math.cos(delta), s = Math.sin(delta);
  return now <= gapSq(box, c * p.x + s * p.z, -s * p.x + c * p.z) + 1e-10;
}

const probe = new Vector3();
// Tuck shoulders only through an open narrow doorway. Keep the ordinary
// walking radius against walls and closed leaves.
export function narrowPassage(hinges, position) {
  for (const hinge of hinges) {
    if (Math.abs(hinge.rotation.y) < 1.35) continue;
    const {max} = hinge.userData.leafBounds;
    if (max.x > .76) continue;
    const local = hinge.parent.worldToLocal(probe.copy(position));
    if (local.y > 0 && local.y < max.y + .25 && Math.abs(local.z) < .7 &&
        local.x > .12 && local.x < max.x - .12) return true;
  }
  return false;
}

// Several exported handles have two levers but no spindle between them.
// Mount each opposed pair on one shared shaft rather than flattening the
// handles into the wood. Existing hardware (including 305) stays intact.
export function mountRoomHandles(leaves, doors, isHandle) {
  const shaft = new CylinderGeometry(.009, .009, 1, 10).rotateX(Math.PI / 2);
  const point = new Vector3();
  for (const {hinge} of leaves) {
    const levers = [];
    for (const mesh of hinge.children) {
      if (!isHandle(mesh.material.name)) continue;
      mesh.updateMatrix();
      const box = new Box3(), {index, attributes} = mesh.geometry;
      for (const i of index.array) {
        box.expandByPoint(point.fromBufferAttribute(attributes.position, i).applyMatrix4(mesh.matrix));
      }
      if (box.max.x - box.min.x < .10 || box.max.z - box.min.z > .035) continue;
      levers.push({box, material:mesh.material});
    }
    if (levers.length !== 2) continue;
    const [a, b] = levers.map(({box}) => box.getCenter(new Vector3()));
    if (a.z * b.z >= 0 || Math.abs(a.x - b.x) > .02 || Math.abs(a.y - b.y) > .01) continue;
    const pin = new Mesh(shaft, levers[0].material);
    pin.name = 'Lever spindle';
    pin.position.lerpVectors(a, b, .5);
    pin.position.x = Math.min(...levers.map(({box}) => box.max.x)) - .013;
    pin.scale.z = Math.abs(a.z - b.z);
    hinge.add(pin);
    doors.set(pin, hinge);
  }
}
