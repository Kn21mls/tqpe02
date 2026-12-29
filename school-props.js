import {Box3, Matrix4, Vector3} from 'three';
import {splitParts} from './doors.js';
import {groupPieces} from './prop-groups.js';

// Every client reads the same exported map, so a piece can be named by its material and its
// authored centre. The rounded grid absorbs tiny matrix differences between browsers while
// keeping neighbouring pieces of the same material apart.
export function stablePropId(name, centre) {
  const family = String(name || 'prop').replace(/[^a-z0-9_]+/gi, '_').slice(0, 28) || 'prop';
  const text = `${name}|${Math.round(centre.x * 10)}|${Math.round(centre.y * 10)}|${Math.round(centre.z * 10)}`;
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${family}#${(hash >>> 0).toString(36)}`;
}
// Loose furniture. Anything the map names here becomes physical near the player.
export const propProfiles = [
  {id: 'chair', test: /chair_beech/, min: .28, max: 1.4, minHeight: .61, minFootprint: .28, maxSpan: .8, mass: () => 4.5, restitution: .12},
  {id: 'desk', test: /desk_laminate|wood_desk|table_white/, min: .3, max: 2.4, minHeight: .58, mass: size => size.x * size.z > .9 ? 24 : 14, restitution: .12},
  {id: 'book', test: /^f3_book_\d$/, min: .015, max: .6, mass: () => .8, restitution: .1},
  {id: 'bag', test: /^bag_(black|navy)$/, min: .1, max: 1.2, mass: () => 2.5, restitution: .15},
  {id: 'sofa', test: /^(leather_(black|black2|red|green)|sofa_yellow)$/, min: .3, max: 3.2, minHeight: .45, minFootprint: .65, mass: () => 40, restitution: .08},
  {id: 'box', test: /^(f3_cabinet_blue|cooler_white)$/, min: .2, max: 1.4, mass: () => 9, restitution: .12},
  {id: 'bottle', test: /^f3_cooler_bottle$/, min: .1, max: .6, mass: () => .6, restitution: .2},
  {id: 'laptop', test: /^laptop_(body|screen|screen_blue)$/, min: .015, max: .6, mass: () => 1.8, restitution: .1},
];
// Legs and frames. A frame joins the one piece it touches; if it touches two, both stay put.
export const hardwareMaterials = /^(steel_black(\.001)?|steel_legs|steel|folding_leg|f3_frame_black|aluminium(\.001)?)$/;
const partCache = new WeakMap(), baseCache = new WeakMap();
function partsOf(mesh) {
  let parts = partCache.get(mesh.geometry);
  if (!parts) partCache.set(mesh.geometry, parts = splitParts(mesh));
  return parts;
}
// A mesh instanced many times is one part per instance.
function instanceBase(geometry) {
  let base = baseCache.get(geometry);
  if (!base) {
    const seen = new Set(), points = [];
    for (let i = 0; i < geometry.index.count; i++) {
      const id = geometry.index.getX(i);
      if (!seen.has(id)) { seen.add(id); points.push(new Vector3().fromBufferAttribute(geometry.attributes.position, id)); }
    }
    base = {points, bounds: new Box3().setFromPoints(points)};
    baseCache.set(geometry, base);
  }
  return base;
}

// Splitting a mesh into pieces is the slow half of the scan and is kept per
// geometry, so a school arriving during play can do it a mesh at a time.
export function splitSchoolProp(mesh) {
  const name = mesh.material?.name ?? '';
  if (!mesh.geometry.index || mesh.isInstancedMesh) return;
  if (hardwareMaterials.test(name) || propProfiles.some(item => item.test.test(name))) partsOf(mesh);
}

// A round scans the same school twice in a row, for its hiding places and for its
// physics. Which parts belong together depends on the numbers below only.
let lastScan = [], lastGroups;
const same = (a, b) => a.id === b.id && a.kind === b.kind && a.family === b.family && a.exclusive === b.exclusive && a.box.equals(b.box);
function groupScan(scanned) {
  if (!lastGroups || lastScan.length !== scanned.length || !scanned.every((part, i) => same(part, lastScan[i]))) {
    lastGroups = groupPieces(scanned, {limits: family => propProfiles.find(item => item.id === family)});
    lastScan = scanned.map(part => ({...part, box: part.box.clone()}));
  }
  return lastGroups;
}

export function scanSchoolProps(meshes) {
  const entryFromSource = new Map();
  const entries = [], hiddenInstances = new Map(), transform = new Matrix4();
  const scanned = [], partInfo = new Map();
  let partId = 0;
  const addEntry = (parts, box, profile, name) => {
    const entry = {parts, box, size: box.getSize(new Vector3()), centre: box.getCenter(new Vector3()), restitution: profile.restitution, name};
    entry.mass = profile.mass(entry.size);
    entry.home = entry.centre.clone();
    entry.id = stablePropId(name, entry.home);
    entry.family = profile.id;
    let volume = 0;
    for (const part of parts) {
      const size = part.box.getSize(new Vector3());
      part.share = size.x * size.y * size.z + 1e-6;
      volume += part.share;
    }
    for (const part of parts) part.share /= volume;
    entries.push(entry);
    for (const part of parts) {
      if (!entryFromSource.has(part.mesh)) entryFromSource.set(part.mesh, new Map());
      const indexed = entryFromSource.get(part.mesh);
      if (part.instance >= 0) indexed.set(part.instance, entry);
      else for (const vertex of part.vertices) indexed.set(vertex, entry);
    }

  };
  for (const mesh of meshes) {
    if (!mesh.geometry.index) continue;
    const name = mesh.material?.name ?? '';
    const profile = propProfiles.find(item => item.test.test(name));
    if (mesh.isInstancedMesh) {
      if (!profile || profile.minHeight) continue;
      const base = instanceBase(mesh.geometry), accepted = new Set();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, transform);
        const matrix = new Matrix4().multiplyMatrices(mesh.matrixWorld, transform);
        const box = base.bounds.clone().applyMatrix4(matrix);
        const size = box.getSize(new Vector3());
        if (Math.max(size.x, size.y, size.z) > profile.max || Math.min(size.x, size.y, size.z) < profile.min) continue;
        accepted.add(i);
        addEntry([{mesh, instance: i, matrix, local: base.points, box}], box, profile, name);
      }
      if (accepted.size) hiddenInstances.set(mesh, accepted);
      continue;
    }
    if (!profile && !hardwareMaterials.test(name)) continue;
    for (const part of partsOf(mesh)) {
      const id = partId++;
      const box = part.bounds.clone().applyMatrix4(mesh.matrixWorld);
      partInfo.set(id, {mesh, instance: -1, matrix: mesh.matrixWorld, local: part.points, triangles: part.triangles, vertices: new Set(part.triangles), box, profile});
      scanned.push({id, kind: profile ? 'prop' : 'hardware', family: profile?.id, exclusive: name === 'steel_black', box});
    }
  }
  const grouping = groupScan(scanned);
  const owned = new Map();
  for (const piece of grouping.pieces) {
    const infos = [...piece.parts, ...piece.hardware].map(id => partInfo.get(id));
    const box = new Box3(new Vector3(piece.box.min.x, piece.box.min.y, piece.box.min.z), new Vector3(piece.box.max.x, piece.box.max.y, piece.box.max.z));
    const profile = propProfiles.find(item => item.id === piece.family);
    addEntry(infos, box, profile, partInfo.get(piece.parts[0]).mesh.material.name);
    for (const info of infos) {
      if (!owned.has(info.mesh)) owned.set(info.mesh, new Set());
      for (const id of info.vertices) owned.get(info.mesh).add(id);
    }
  }
  const pieceStats = {pieces: grouping.pieces.length, shared: 0, large: 0, small: 0, incomplete: 0};
  for (const item of grouping.rejected) pieceStats[item.reason]++;
  return {entries, hiddenInstances, owned, pieceStats, entryFromSource};
}
