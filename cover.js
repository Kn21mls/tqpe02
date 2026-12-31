import {Box3, BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Matrix4, Mesh, Vector3} from 'three';
import {computeBoundsTree} from 'three-mesh-bvh';
import {splitParts} from './doors.js';
import {makeLockerSeamStops, perforatedLockerFace, reviewedLockerFace} from './grey-locker-visual.js';

const up = new Vector3(0, 1, 0);
const down = new Vector3(0, -1, 0);
const coverCellSize = 8;
const coverData = new WeakMap();
const sourceData = new WeakMap();

function materialName(mesh) {
  return mesh?.material?.name ?? '';
}

function panelBounds(part) {
  const points = part.points.map(point => point.clone().applyMatrix4(part.mesh.matrixWorld));
  const average = points.reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(points.length);
  let xx = 0, zz = 0, xz = 0;
  for (const point of points) {
    const x = point.x - average.x, z = point.z - average.z;
    xx += x * x;
    zz += z * z;
    xz += x * z;
  }
  const angle = Math.atan2(2 * xz, xx - zz) / 2;
  const tangent = new Vector3(Math.cos(angle), 0, Math.sin(angle));
  const normal = new Vector3(-tangent.z, 0, tangent.x);
  const bounds = new Box3().setFromPoints(points.map(point =>
    new Vector3(point.dot(tangent), point.y, point.dot(normal))
  ));
  const size = bounds.getSize(new Vector3());
  const center = bounds.getCenter(new Vector3());
  const centerWorld = tangent.clone().multiplyScalar(center.x).addScaledVector(normal, center.z).setY(center.y);
  return {tangent, normal, bounds, size, center: centerWorld};
}

// The exported lockers have a thin leaf over a closed steel box. Finding the
// real back wall gives the opening direction even on diagonal banks of lockers.
function faceAndDepth(panel, camera, hit, type) {
  const {center, normal, size} = panel;
  const expectedShell = type === 'locker' ? /^locker_steel/ : /^cabinet_oak/;
  const probe = new Vector3();
  const directions = [normal.clone(), normal.clone().negate()];
  const backs = directions.map(direction => {
    probe.copy(center).addScaledVector(direction, size.z / 2 + .018);
    return hit(probe, direction, .82);
  });
  const back = backs.findIndex(item => expectedShell.test(materialName(item?.object)) && item.distance > .15);
  if (back !== -1) {
    return {outward: directions[1 - back], depth: backs[back].distance + size.z / 2 + .018, shell: backs[back].object};
  }
  // Keep support for thin standalone mock panels and cabinets with an open body.
  const side = camera && camera.position.clone().sub(center).dot(normal) < 0 ? 1 : 0;
  return {outward: directions[side], depth: .44, shell: null};
}

function coverPanels(meshes, narrowest) {
  const candidates = new Map();
  for (const mesh of meshes) {
    if (mesh.isInstancedMesh || !mesh.geometry?.index) continue;
    const material = materialName(mesh);
    if (!/^(locker_door|cabinet_oak)/.test(material)) continue;
    const type = material.startsWith('cabinet') ? 'cabinet' : 'locker';
    const parts = splitParts(mesh);
    const authoredId = parts.length === 1 && /^cover\.[a-z0-9.-]+$/.test(mesh.userData.nis_id) ? mesh.userData.nis_id : null;
    for (const part of parts) {
      const panel = panelBounds(part);
      const {center, size} = panel;
      if (size.y < .42 || size.y > 2.1 || size.z > .16 || size.x < narrowest || size.x > .95) continue;
      const id = authoredId ?? (type + ':' + center.toArray().map(axis => Math.round(axis * 50)).join(':'));
      if (!candidates.has(id)) candidates.set(id, {id, part, panel, type, threshold: center});
    }
  }
  return [...candidates.values()];
}

function resolveCover(candidate, {meshes, camera, hit, scene, reviewedGreyLockers = false, requireShell = Boolean(scene)}) {
  if (candidate.table) return resolveDesk(candidate.table, hit);
  const {id, part, panel, type} = candidate;
  const {center, size, bounds} = panel;
  const {outward, depth, shell} = faceAndDepth(panel, camera, hit, type);
  if (requireShell && !shell) return null;
  const probe = center.clone().addScaledVector(outward, .58).setY(bounds.min.y + 1.6);
  const floor = hit(probe, down, 1.87);
  if (!floor || bounds.min.y - floor.point.y > .75 || floor.point.y - bounds.min.y > .12) return null;
  const inside = center.clone().addScaledVector(outward, -Math.min(depth * .5, .33));
  inside.y = Math.min(bounds.max.y - .18, Math.max(bounds.min.y + .2, floor.point.y + 1.19));
  const threshold = center.clone().addScaledVector(outward, size.z / 2 + .08).setY(inside.y);
  const entry = center.clone().addScaledVector(outward, .58).setY(floor.point.y + 1.62);
  const yaw = Math.atan2(-outward.x, -outward.z);
  const spot = {id, type, inside, entry, exit: entry.clone(), threshold, outward, yaw,
    dimensions: {width: size.x, height: size.y, depth}};
  const reviewedFace = reviewedGreyLockers && type === 'locker' && shell && reviewedLockerFace(part,panel);
  coverData.set(spot, {part, panel, shell, scene, meshes, reviewedFace});
  return spot;
}

function resolveDesk(table, hit) {
  const {box, centre, size, id: key} = table;
  const origin = centre.clone().setY(box.min.y + .22);
  const floor = hit(origin, down, .55);
  if (!floor || box.max.y - floor.point.y < .56) return null;
  const ground = floor.point.y;
  const inside = centre.clone().setY(ground + Math.min(.49, box.max.y - ground - .19));
  if (hit(inside, up, .13) || !hit(inside, up, .65)) return null;
  for (const [x, z] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    const outward = new Vector3(x, 0, z);
    const tangent = new Vector3(z, 0, -x);
    const extent = x ? size.x : size.z;
    const threshold = inside.clone().addScaledVector(outward, extent / 2 + .035);
    const entry = threshold.clone().addScaledVector(outward, .52).setY(ground + 1.62);
    if (!standingPoint(entry, outward, hit) ||
        !clearApproach(threshold, inside, hit, ground, [.19, .36, inside.y - ground], .12)) continue;
    const width = Math.max(.26, (x ? size.z : size.x) - .16);
    const spot = {id: 'under:' + key, type: 'desk', prop: key, inside, entry, exit: entry.clone(), threshold, outward,
      yaw: Math.atan2(-outward.x, -outward.z), dimensions: {width, height: .5, depth: extent}};
    coverData.set(spot, {panel: {center: threshold, size: {x: width, y: .47}, tangent}});
    return spot;
  }
  return null;
}

export function usesReviewedGreyLocker(spot) {
  return Boolean(coverData.get(spot)?.reviewedFace);
}

// Visual starting angle only: frame the photographed upper perforations in
// the upper half of view; never move the stored eye, threshold or hitbox.
export function reviewedGreyLockerPeekPitch(spot) {
  const data = coverData.get(spot);
  if (!data?.reviewedFace) return null;
  const holes = data.reviewedFace.pattern[0];
  const mid = holes.reduce((sum,[,py]) => sum + py,0) / holes.length;
  const y = data.panel.bounds.max.y - mid / 1220 * data.panel.size.y;
  const distance = Math.abs(data.panel.center.clone().sub(spot.inside).dot(spot.outward));
  return Math.min(1.12,Math.max(.32,Math.atan2(y - spot.inside.y,distance) - .265));
}

export function findCoverSpots(options) {
  return createCoverCatalogue(options).all();
}

// Resolve the shell and walking surface once per candidate, when it reaches interaction range.
export function createCoverCatalogue(options) {
  const desks = (options.props ?? []).filter(entry => entry.family === 'desk')
    .map(table => ({id: 'under:' + table.id, threshold: table.centre, table}));
  const candidates = [...coverPanels(options.meshes, options.narrowest ?? .26), ...desks];
  const index = createCoverIndex(candidates), resolved = new Map();
  function resolve(candidate) {
    if (!candidate) return null;
    if (!resolved.has(candidate.id)) resolved.set(candidate.id, resolveCover(candidate, options));
    return resolved.get(candidate.id);
  }
  return {
    candidates: candidates.length,
    get: key => resolve(index.get(key)),
    near: (position, reach) => index.near(position, reach + .2).map(resolve)
      .filter(spot => spot && spot.threshold.distanceToSquared(position) <= reach ** 2),
    all() {
      const spots = candidates.map(resolve).filter(Boolean);
      const point = options.camera?.position;
      return point ? spots.sort((a, b) => a.entry.distanceToSquared(point) - b.entry.distanceToSquared(point)) : spots;
    },
  };
}

export function createCoverIndex(spots) {
  const cells = new Map(), byId = new Map();
  const axes = v => v.toArray().map(value => Math.floor(value / coverCellSize));
  for (const spot of spots) {
    const key = axes(spot.threshold).join(',');
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(spot);
    byId.set(spot.id, spot);
  }
  return {
    get: id => byId.get(id),
    near(position, reach) {
      const [x, y, z] = axes(position);
      const span = Math.ceil(reach / coverCellSize);
      const nearby = [];
      for (let dx = -span; dx <= span; dx++) {
        for (let dy = -span; dy <= span; dy++) {
          for (let dz = -span; dz <= span; dz++) {
            const cell = cells.get([x + dx, y + dy, z + dz].join(','));
            for (const spot of cell ?? []) if (position.distanceToSquared(spot.threshold) <= reach ** 2) nearby.push(spot);
          }
        }
      }
      return nearby;
    },
  };
}

function openingFaces(data) {
  const {part, panel, shell} = data;
  if (!shell) return [];
  const geometry = sourceData.get(shell)?.original ?? shell.geometry;
  const {index} = geometry;
  const position = geometry.attributes.position;
  const {center, tangent, normal, size, bounds} = panel;
  const point = new Vector3(), triangle = [];
  const faces = [];
  for (let i = 0; i < index.count; i += 3) {
    let middle = 0;
    let isFront = true;
    for (let j = 0; j < 3; j++) {
      const vertex = index.getX(i + j);
      triangle[j] = vertex;
      point.fromBufferAttribute(position, vertex).applyMatrix4(shell.matrixWorld).sub(center);
      const lateral = point.dot(tangent);
      middle += lateral / 3;
      if (Math.abs(point.dot(normal)) > size.z / 2 + .018 || Math.abs(lateral) > size.x / 2 + .03 ||
          point.y + center.y < bounds.min.y - .09 || point.y + center.y > bounds.max.y + .09) isFront = false;
    }
    if (isFront && Math.abs(middle) < size.x * .42) faces.push(...triangle);
  }
  // Some mesh primitives themselves carry the replica front in the door material.
  if (shell === part.mesh) {
    const leafFaces = new Set();
    for (let i = 0; i < part.triangles.length; i += 3) leafFaces.add(part.triangles.slice(i, i + 3).join(','));
    return faces.filter((_, i) => !leafFaces.has(faces.slice(i - i % 3, i - i % 3 + 3).join(',')));
  }
  return faces;
}

function markRemoved(mesh, spot, triangles) {
  if (!triangles.length) return;
  if (!sourceData.has(mesh)) sourceData.set(mesh, {original: mesh.geometry, removals: new Map()});
  const {removals} = sourceData.get(mesh);
  const faces = removals.get(spot) ?? [];
  for (let i = 0; i < triangles.length; i += 3) faces.push(triangles.slice(i, i + 3).join(','));
  removals.set(spot, faces);
}

function refreshSource(mesh) {
  const source = sourceData.get(mesh);
  const old = mesh.geometry;
  if (source.removals.size === 0) {
    mesh.geometry = source.original;
    sourceData.delete(mesh);
  } else {
    const removed = new Set([...source.removals.values()].flat());
    const {index} = source.original;
    const kept = [];
    for (let i = 0; i < index.count; i += 3) {
      const face = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      if (!removed.has(face.join(','))) kept.push(...face);
    }
    mesh.geometry = new BufferGeometry();
    for (const [name, attribute] of Object.entries(source.original.attributes)) mesh.geometry.setAttribute(name, attribute);
    mesh.geometry.setIndex(kept);
    if (kept.length) computeBoundsTree.call(mesh.geometry, {indirect: true});
  }
  if (old !== source.original) old.dispose();
}

function croppedLeafGeometry(part) {
  const geometry = new BufferGeometry();
  const indices = [...new Set(part.triangles)];
  const local = new Map(indices.map((id, i) => [id, i]));
  for (const [name, attribute] of Object.entries(part.mesh.geometry.attributes)) {
    const values = [];
    for (const id of indices) {
      for (let component = 0; component < attribute.itemSize; component++) values.push(attribute.getComponent(id, component));
    }
    geometry.setAttribute(name, new Float32BufferAttribute(values, attribute.itemSize));
  }
  geometry.setIndex(part.triangles.map(id => local.get(id)));
  return geometry;
}

function ventedLockerGeometry(part, panel) {
  if (panel.size.z > .015) return null;
  const attributes = part.mesh.geometry.attributes;
  const points = [...new Set(part.triangles)].map(id => ({
    id, point: new Vector3().fromBufferAttribute(attributes.position, id).applyMatrix4(part.mesh.matrixWorld),
  }));
  const across = (a, b) => a.point.dot(panel.tangent) - b.point.dot(panel.tangent);
  const lower = points.filter(({point}) => point.y - panel.bounds.min.y < .015).sort(across);
  const upper = points.filter(({point}) => panel.bounds.max.y - point.y < .015).sort(across);
  if (lower.length < 2 || upper.length < 2 || lower.length + upper.length !== points.length) return null;

  // A packed locker leaf is a painted rectangular plane. Interpolate its
  // corners and material attributes across a grid that omits three slots.
  const corners = [lower[0], lower.at(-1), upper[0], upper.at(-1)];
  const width = [0, .24, .76, 1];
  const halfSlot = .0065 / panel.size.y;
  const height = [0, ...[.64, .664, .688].flatMap(level => [level - halfSlot, level + halfSlot]), 1];
  const geometry = new BufferGeometry();
  for (const [name, attribute] of Object.entries(attributes)) {
    const values = [];
    for (const y of height) {
      for (const x of width) {
        const weights = [(1 - x) * (1 - y), x * (1 - y), (1 - x) * y, x * y];
        for (let component = 0; component < attribute.itemSize; component++) {
          values.push(corners.reduce((sum, {id}, index) => sum + weights[index] * attribute.getComponent(id, component), 0));
        }
      }
    }
    geometry.setAttribute(name, new Float32BufferAttribute(values, attribute.itemSize));
  }

  const [a, b, c] = part.triangles.slice(0, 3).map(id => points.find(point => point.id === id).point);
  const originalNormal = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a));
  const reverse = originalNormal.dot(panel.normal) < 0;
  const triangles = [];
  for (let row = 0; row < height.length - 1; row++) {
    for (let col = 0; col < width.length - 1; col++) {
      if (col === 1 && row % 2 === 1) continue;
      const lowerLeft = row * width.length + col;
      const lowerRight = lowerLeft + 1;
      const upperLeft = lowerLeft + width.length;
      const upperRight = upperLeft + 1;
      triangles.push(...(reverse
        ? [lowerLeft, upperRight, lowerRight, lowerLeft, upperLeft, upperRight]
        : [lowerLeft, lowerRight, upperRight, lowerLeft, upperRight, upperLeft]));
    }
  }
  geometry.setIndex(triangles);
  return geometry;
}
function createLeaf(data, spot) {
  const {part, panel, scene} = data;
  const {center, size, tangent, bounds} = panel;
  const pivot = center.clone().addScaledVector(tangent, -size.x / 2).setY(bounds.min.y);
  const hinge = new Group();
  hinge.userData.coverId = spot.id;
  hinge.position.copy(scene.worldToLocal(pivot));
  scene.add(hinge);
  hinge.updateWorldMatrix(true, false);

  const vented = spot.type === 'locker' && ventedLockerGeometry(part, panel);
  const geometry = vented || croppedLeafGeometry(part);
  const transform = new Matrix4().copy(hinge.matrixWorld).invert().multiply(part.mesh.matrixWorld);
  geometry.applyMatrix4(transform);
  const originalMaterial = part.mesh.material;
  const material = originalMaterial.clone();
  material.onBeforeCompile = originalMaterial.onBeforeCompile.bind(originalMaterial);
  material.customProgramCacheKey = originalMaterial.customProgramCacheKey.bind(originalMaterial);
  material.side = DoubleSide;
  const leaf = new Mesh(geometry, material);
  leaf.castShadow = part.mesh.castShadow;
  leaf.receiveShadow = part.mesh.receiveShadow;
  hinge.add(leaf);
  if (data.reviewedFace) {
    // Presentation changes only. Keep the previous collision/cover geometry
    // for ray probes, E interactions and Rapier; do not turn the cutouts into
    // new projectile or movement openings.
    leaf.visible = false;
    const visualGeometry = perforatedLockerFace(part,data.reviewedFace).applyMatrix4(transform);
    const visual = new Mesh(visualGeometry,material);
    visual.name = 'Reviewed grey locker · perforated leaf';
    visual.castShadow = leaf.castShadow;
    visual.receiveShadow = leaf.receiveShadow;
    hinge.add(visual);
    data.visual = visual;
    data.stops = makeLockerSeamStops(data,spot);
    if (data.stops) scene.add(data.stops);
  }
  hinge.updateMatrixWorld(true);
  data.meshes.push(leaf);
  data.hinge = hinge;
  data.leaf = leaf;
  data.angle = Math.sign(spot.outward.dot(new Vector3().crossVectors(up, tangent))) * Math.PI * .49;
}

// Populate a copy of the room-door map before building the Rapier world. Locker
// leaves then use its existing kinematic collision path without entering DoorSwings.
export function prepareCoverSpots(spots, physicsDoors) {
  const sources = new Set();
  for (const spot of spots) {
    const data = coverData.get(spot);
    if (!data?.scene) continue;
    if (!data.hinge) {
      const {part, shell} = data;
      const opening = data.opening ??= openingFaces(data);
      createLeaf(data, spot);
      markRemoved(part.mesh, spot, part.triangles);
      data.sources = [part.mesh];
      if (opening.length) {
        markRemoved(shell, spot, opening);
        if (shell !== part.mesh) data.sources.push(shell);
      }
      for (const source of data.sources) sources.add(source);
    }
    physicsDoors?.set(data.leaf, data.hinge);
  }
  for (const source of sources) refreshSource(source);
}

export function setCoverDoor(spot, progress) {
  if (!spot) return;
  if (progress > 0) prepareCoverSpots([spot]);
  const data = coverData.get(spot);
  if (!data?.hinge) return;
  data.hinge.rotation.y = data.angle * Math.min(Math.max(progress, 0), 1);
  data.hinge.updateMatrixWorld(true);
}

export function releaseCoverSpots(spots, physicsDoors) {
  const sources = new Set();
  for (const spot of spots) {
    const data = coverData.get(spot);
    if (!data?.hinge) continue;
    for (const source of data.sources) {
      sourceData.get(source).removals.delete(spot);
      sources.add(source);
    }
    physicsDoors?.delete(data.leaf);
    data.hinge.removeFromParent();
    data.visual?.geometry.dispose();
    if (data.stops) {
      data.stops.removeFromParent();
      data.stops.geometry.dispose();
      data.stops.material.dispose();
    }
    data.visual = data.stops = null;
    const index = data.meshes.indexOf(data.leaf);
    if (index !== -1) data.meshes.splice(index, 1);
    data.leaf.geometry.dispose();
    data.leaf.material.dispose();
    data.hinge = data.leaf = null;
  }
  for (const source of sources) refreshSource(source);
}

export function nearestCover(spots, position, direction, maxDistance = 1.55) {
  let best = null, bestDistance = Infinity;
  const offset = new Vector3();
  for (const spot of spots) {
    offset.subVectors(position, spot.exit).setY(0);
    const distance = offset.length();
    if (distance > maxDistance || Math.abs(position.y - spot.exit.y) > .9) continue;
    if (spot.outward && offset.dot(spot.outward) < -.42) continue;
    if (direction) {
      offset.subVectors(spot.threshold ?? spot.exit, position).setY(0).normalize();
      if (offset.dot(direction) < .25) continue;
    }
    if (distance < bestDistance) {
      bestDistance = distance;
      best = spot;
    }
  }
  return best;
}

export function aimedCover(spots, position, direction, hit) {
  let nearest = null, bestDistance = 1.8;
  const point = new Vector3();
  for (const spot of spots) {
    const panel = coverData.get(spot)?.panel;
    if (!panel) continue;
    const facing = direction.dot(spot.outward);
    if (facing > -.06) continue;
    const distance = point.subVectors(panel.center, position).dot(spot.outward) / facing;
    if (distance < .06 || distance > bestDistance) continue;
    point.copy(position).addScaledVector(direction, distance).sub(panel.center);
    if (Math.abs(point.y) > panel.size.y * .5 || Math.abs(point.dot(panel.tangent)) > panel.size.x * .5) continue;
    if (hit(position, direction, distance - .04)) continue;
    nearest = spot;
    bestDistance = distance;
  }
  return nearest;
}

function standingPoint(point, outward, hit) {
  const probe = point.clone();
  const floor = hit(probe, down, 1.87);
  if (!floor || Math.abs(floor.point.y + 1.62 - point.y) > .25) return null;
  point.y = floor.point.y + 1.62;
  const inward = outward.clone().negate();
  const free = [-.19, 0, .19].every(lateral => {
    probe.set(point.x + outward.z * lateral, floor.point.y + .07, point.z - outward.x * lateral);
    if (hit(probe, up, 1.67)) return false;
    probe.y += .85;
    return !hit(probe, outward, .27) && !hit(probe, inward, .27);
  });
  return free ? point : null;
}

function clearApproach(from, to, hit, floorY, heights, radius) {
  const direction = new Vector3().subVectors(to, from).setY(0);
  const distance = direction.length();
  if (distance < .01) return true;
  direction.divideScalar(distance);
  const probe = new Vector3();
  return [-radius, 0, radius].every(lateral => heights.every(height => {
    probe.set(from.x + direction.z * lateral, floorY + height, from.z - direction.x * lateral);
    return !hit(probe, direction, distance - .005);
  }));
}

// Check the branch of the walking path outside the cabinet. The short passage
// through the leaf is controlled by the opening animation and uses its geometry.
export function clearCoverEntry(spot, position, hit) {
  const {outward, entry} = spot;
  if (!entry || !outward) return null;
  const point = standingPoint(entry.clone(), outward, hit);
  return point && clearApproach(position, point, hit, point.y - 1.62, [.13, .75, 1.24], .16) ? point : null;
}

export function clearCoverExit(spot, hit) {
  const outward = spot.outward ?? new Vector3(Math.sin(spot.yaw), 0, Math.cos(spot.yaw));
  const tangent = new Vector3(outward.z, 0, -outward.x);
  for (const retreat of [0, .32, .64, .96]) {
    for (const lateral of [0, -.32, .32, -.60, .60]) {
      const destination = spot.exit.clone().addScaledVector(outward, retreat).addScaledVector(tangent, lateral);
      const point = standingPoint(destination, outward, hit);
      if (point && (!spot.threshold || clearApproach(spot.threshold, point, hit, point.y - 1.62, [.13, .75, 1.24], .14))) return point;
    }
  }
  return null;
}

// A sent command is not an accepted exit. While the leaf is open, keep the
// camera behind the threshold until the private snapshot releases the slot.
export function waitForCoverRelease(motion, now, send) {
  if (motion.exitDeadline === undefined) {
    if (!send()) return false;
    motion.exitDeadline = now + 1500;
  }
  return now < motion.exitDeadline;
}

export function confirmCoverRelease(motion, myCover, pose) {
  if (!motion?.leaving || motion.exitDeadline === undefined || myCover !== null || !pose) return false;
  // A forced release (capture, spawn or teleport) still uses the normal reset.
  const goal = motion.outside;
  if (Math.hypot(pose[0] - goal.x, pose[2] - goal.z) > .05 || Math.abs(pose[1] + 1.62 - goal.y) > .25) return false;
  goal.fromArray(pose).y += 1.62;
  motion.released = true;
  return true;
}

// Check the narrower crouched path only after the real leaf is fully open.
export function clearCoverPassage(spot, hit, outside = spot.entry) {
  if (!spot.entry || !spot.threshold) return false;
  const floorY = spot.entry.y - 1.62;
  const radius = Math.min(.12, Math.max(.04, spot.dimensions.width * .5 - .065));
  const top = spot.inside.y - floorY;
  const heights = [.13, Math.min(.62, top), top];
  return clearApproach(spot.threshold, spot.inside, hit, floorY, heights, radius) &&
    clearApproach(outside, spot.threshold, hit, floorY, heights, radius);
}
