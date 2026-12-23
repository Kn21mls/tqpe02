// Split the verified v101 school core into spatial zones for Solo Free.
// The build is deterministic and has no network inputs: it decodes the same
// meshopt payload the runtime already ships, keeps connected door/hardware/
// furniture pieces whole, and writes self-contained zone GLBs plus a manifest.
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {mkdir, readFile, readdir, unlink, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {BufferAttribute, BufferGeometry, Box3, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Vector3} from 'three';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import Encoder from 'meshoptimizer/meshopt_encoder.js';
import {readStreamGlb, writeGlb} from './build-map-stream.mjs';
import {groupPieces} from '../prop-groups.js';
import {propProfiles, hardwareMaterials} from '../school-props.js';
import {buildEveningField} from '../after-hours-field.js';
import {corridorFixtureMaterial} from '../corridor-lights.js';

export const CELL = 24, BAND_LOW = 3.35, BAND_HIGH = 7.5;
const ORIGIN_X = 10, ORIGIN_Z = 10;

const sha = value => createHash('sha256').update(value).digest('hex');
const align4 = n => (n + 3) & ~3;
const jsonTag = 0x4e4f534a, binTag = 0x004e4942;

const DOOR_MATERIALS = new Set([
  'door_oak', 'kz_door_light', 'kz_door_wc', 'stainless', 'f3_brass_handle',
  'door_glass', 'door_glass_insert', 'glass', 'f3 • f3_door_poster',
  'paper_notice', 'V54 • Печать на памятках', 'values_panel',
]);
const LOCKER_RE = /^(locker_door|cabinet_oak)/;
const HARDWARE_RE = new RegExp(hardwareMaterials.source);

const fieldCategory = name => {
  if (corridorFixtureMaterial(name)) return 'panel';
  if (/^room_(lab|class|it|service|admin|305_floor)/.test(name)) return 'room';
  if (/^(roller_blind|vertical_blind|blind_white|stair_blind|curtain_cream|blinds_pink|window_glass|blind$)/.test(name))
    return 'window';
  if (/^pot_(beige|white|terracotta|brown)/.test(name)) return 'pot';
  if (/^locker_steel|сталь шкафчиков/.test(name)) return 'locker';
  if (/Тёплая нить/.test(name)) return 'pendant';
  if (/^door_glass/.test(name)) return 'door';
  return null;
};
const fieldRelevant = name => name === 'hall_maple' || name.includes('спортивное покрытие') || Boolean(fieldCategory(name));

const bandOf = y => (y < BAND_LOW ? 0 : y < BAND_HIGH ? 1 : 2);
const cellKey = (x, y, z) => Math.floor((x - ORIGIN_X) / CELL) + ',' + Math.floor((z - ORIGIN_Z) / CELL) + ',' + bandOf(y);

function parseKey(key) {
  const [ix, iz, band] = key.split(',').map(Number);
  return {ix, iz, band};
}
function cellBounds(key) {
  const {ix, iz, band} = parseKey(key);
  return [ORIGIN_X + ix * CELL, band === 0 ? -10 : band === 1 ? BAND_LOW : BAND_HIGH,
    ORIGIN_Z + iz * CELL, ORIGIN_X + (ix + 1) * CELL, band === 0 ? BAND_LOW : band === 1 ? BAND_HIGH : 20,
    ORIGIN_Z + (iz + 1) * CELL];
}

function transformBox(matrix, min, max) {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  const e = matrix.elements;
  for (let c = 0; c < 8; c++) {
    const x = c & 1 ? max[0] : min[0];
    const y = c & 2 ? max[1] : min[1];
    const z = c & 4 ? max[2] : min[2];
    const X = e[0] * x + e[4] * y + e[8] * z + e[12];
    const Y = e[1] * x + e[5] * y + e[9] * z + e[13];
    const Z = e[2] * x + e[6] * y + e[10] * z + e[14];
    if (X < x0) x0 = X; if (X > x1) x1 = X;
    if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
    if (Z < z0) z0 = Z; if (Z > z1) z1 = Z;
  }
  return {min: [x0, y0, z0], max: [x1, y1, z1]};
}

function boxOverlap(a, b, grow) {
  return a.min[0] - grow <= b.max[0] && a.max[0] + grow >= b.min[0] &&
    a.min[1] - grow <= b.max[1] && a.max[1] + grow >= b.min[1] &&
    a.min[2] - grow <= b.max[2] && a.max[2] + grow >= b.min[2];
}

function concatTyped(chunks, Type) {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const out = new Type(total);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length; }
  return out;
}

// Connected triangles by equal local positions, the same criterion doors.js
// and school-props.js use. Returns triangle-id arrays, one per component.
function connectedComponents(posAccessor, idxAccessor, decoded) {
  const count = posAccessor.count;
  const pos = new Float32Array(decoded[0].buffer, decoded[0].byteOffset + posAccessor.byteOffset, count * 3);
  const indexView = idxAccessor.componentType === 5123 ? decoded[2] : decoded[3];
  const indexBytes = idxAccessor.componentType === 5123 ? 2 : 4;
  const idx = idxAccessor.componentType === 5123
    ? new Uint16Array(indexView.buffer, indexView.byteOffset + idxAccessor.byteOffset, idxAccessor.count)
    : new Uint32Array(indexView.buffer, indexView.byteOffset + idxAccessor.byteOffset, idxAccessor.count);
  const parent = new Int32Array(count);
  for (let i = 0; i < count; i++) parent[i] = i;
  const keyToVertex = new Map();
  for (let i = 0; i < count; i++) {
    const key = pos[i * 3] + ',' + pos[i * 3 + 1] + ',' + pos[i * 3 + 2];
    const existing = keyToVertex.get(key);
    if (existing === undefined) keyToVertex.set(key, i);
    else parent[i] = existing;
  }
  function root(i) {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
    return i;
  }
  for (let i = 0; i < idx.length; i += 3) {
    const a = root(idx[i]);
    for (const offset of [1, 2]) {
      const b = root(idx[i + offset]);
      if (a !== b) parent[b] = a;
    }
  }
  const groups = new Map();
  for (let i = 0; i < idx.length; i += 3) {
    const r = root(idx[i]);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(i / 3);
  }
  return {groups: [...groups.values()], idx, pos};
}

export async function buildV101Spatial(root, {check = false, project = null} = {}) {
  await Promise.all([MeshoptDecoder.ready, Encoder.ready]);
  const at = path => resolve(root, path), dist = path => at('dist/room-305/' + path);
  const map = JSON.parse(await readFile(dist('school-v101.json'), 'utf8'));
  // The stream manifest pins the exact core we decode.
  const streamPath = dist('maps/stream-v1-' + map.geometry.sha256.slice(0, 16) + '.json');
  const stream = JSON.parse(await readFile(streamPath, 'utf8'));
  const corePath = dist(stream.core.url);
  const coreBytes = await readFile(corePath);
  if (sha(coreBytes) !== stream.core.sha256) throw Error('v101 core pin mismatch');
  const {gltf: g, bin} = readStreamGlb(coreBytes);
  if (g.scenes.length < 1 || g.animations?.length || g.skins?.length) throw Error('Unexpected v101 core');
  if (project === undefined) {
    project = null;
    try {
      const runtime = await import('../spatial-zones.js');
      project = {pin: runtime.spatialZonesPins?.[map.geometry.sha256] ?? null};
    } catch {}
  }

  const decoded = g.bufferViews.slice(0, 9).map((view, index) => {
    const z = view.extensions?.EXT_meshopt_compression;
    if (!z) throw Error('Missing meshopt view ' + index);
    const out = new Uint8Array(new ArrayBuffer(z.count * z.byteStride));
    MeshoptDecoder.decodeGltfBuffer(out, z.count, z.byteStride,
      bin.subarray(z.byteOffset, z.byteOffset + z.byteLength), z.mode, z.filter);
    return out;
  });

  // World matrices from the default scene, following GLTFLoader traversal.
  const sceneNodes = g.scenes[g.scene ?? 0].nodes;
  const world = new Map();
  const order = [];
  const visit = (id, parent) => {
    if (world.has(id)) return;
    const node = g.nodes[id];
    const local = new Matrix4();
    if (node.matrix) local.fromArray(node.matrix);
    else local.compose(
      new Vector3().fromArray(node.translation ?? [0, 0, 0]),
      new Quaternion().fromArray(node.rotation ?? [0, 0, 0, 1]),
      new Vector3().fromArray(node.scale ?? [1, 1, 1]));
    const matrix = parent.clone().multiply(local);
    world.set(id, matrix);
    order.push(id);
    for (const child of node.children ?? []) visit(child, matrix);
  };
  const identity = new Matrix4();
  for (const id of sceneNodes) visit(id, identity);

  const materialName = id => g.materials[id]?.name ?? '';
  const propProfileFor = name => propProfiles.find(item => item.test.test(name));
  const categoryOf = name => {
    if (DOOR_MATERIALS.has(name) || LOCKER_RE.test(name)) return 'component';
    if (propProfileFor(name) || HARDWARE_RE.test(name)) return 'prop';
    return 'static';
  };

  const accessor = id => g.accessors[id];
  const indexOf = prim => accessor(prim.indices);
  const triCountOf = prim => indexOf(prim).count / 3;

  // Result stores.
  const zones = new Map();
  function zone(key) {
    let z = zones.get(key);
    if (!z) zones.set(key, z = {
      key, items: [], instances: new Map(), min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity],
    });
    return z;
  }
  function expand(z, box) {
    for (let i = 0; i < 3; i++) {
      z.min[i] = Math.min(z.min[i], box.min[i]);
      z.max[i] = Math.max(z.max[i], box.max[i]);
    }
  }

  const propPieces = []; // {nodeId, meshIndex, pi, tris, box, category, kind, family, exclusive}
  const doorPieces = [];
  // Instances: decoded per node.
  function instanceMatrices(node) {
    const inst = node.extensions?.EXT_mesh_gpu_instancing;
    if (!inst) return null;
    const ta = accessor(inst.attributes.TRANSLATION), ra = accessor(inst.attributes.ROTATION), sa = accessor(inst.attributes.SCALE);
    const matrices = [];
    const trView = decoded[ta.bufferView], roView = decoded[ra.bufferView], scView = decoded[sa.bufferView];
    const trBuf = new Float32Array(trView.buffer, trView.byteOffset + ta.byteOffset, ta.count * 3);
    const roBuf = new Int16Array(roView.buffer, roView.byteOffset + ra.byteOffset, ra.count * 4);
    const scBuf = new Float32Array(scView.buffer, scView.byteOffset + sa.byteOffset, sa.count * 3);
    for (let i = 0; i < ta.count; i++) {
      const t = new Vector3(trBuf[i * 3], trBuf[i * 3 + 1], trBuf[i * 3 + 2]);
      const q = new Quaternion(roBuf[i * 4] / 32767, roBuf[i * 4 + 1] / 32767, roBuf[i * 4 + 2] / 32767, roBuf[i * 4 + 3] / 32767).normalize();
      const s = new Vector3(scBuf[i * 3], scBuf[i * 3 + 1], scBuf[i * 3 + 2]);
      matrices.push(new Matrix4().compose(t, q, s));
    }
    return matrices;
  }
  const instanceCache = new Map();

  // Collect primitives in traversal order, also building the field model.
  const fieldMeshes = [];
  for (const nodeId of order) {
    const node = g.nodes[nodeId];
    if (node.mesh === undefined) continue;
    const mesh = g.meshes[node.mesh];
    const matrix = world.get(nodeId);
    const instances = instanceMatrices(node);
    if (instances) {
      instanceCache.set(nodeId, instances);
      // Instancing applies to the whole node: choose one zone per instance
      // from the union bounds of every primitive, then keep all primitives
      // together there so instance indices can never diverge.
      const union = {min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity]};
      for (const prim of mesh.primitives) {
        const pa = accessor(prim.attributes.POSITION);
        if (!pa.min || !pa.max) throw Error('Missing position bounds');
        for (let a = 0; a < 3; a++) {
          union.min[a] = Math.min(union.min[a], pa.min[a]);
          union.max[a] = Math.max(union.max[a], pa.max[a]);
        }
      }
      const per = new Map();
      for (let i = 0; i < instances.length; i++) {
        const m = matrix.clone().multiply(instances[i]);
        const box = transformBox(m, union.min, union.max);
        const key = cellKey((box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2);
        const z = zone(key);
        expand(z, box);
        if (!per.has(key)) per.set(key, []);
        per.get(key).push(i);
      }
      for (const [key, list] of per) {
        const z = zone(key);
        const entry = {nodeId, meshIndex: node.mesh, matrix: matrix.clone(), instances: list, prims: []};
        for (const [pi, prim] of mesh.primitives.entries()) {
          if (prim.mode !== undefined || prim.targets || prim.extensions) throw Error('Unsupported primitive feature');
          const posAcc = accessor(prim.attributes.POSITION);
          const materialId = prim.material;
          entry.prims.push({pi, prim, materialId, category: categoryOf(materialName(materialId)),
            localBox: {min: posAcc.min, max: posAcc.max}});
        }
        z.instances.set(nodeId, entry);
      }
    }
    for (const [pi, prim] of mesh.primitives.entries()) {
      if (prim.mode !== undefined || prim.targets || prim.extensions) throw Error('Unsupported primitive feature');
      const posAcc = accessor(prim.attributes.POSITION);
      const localBox = {min: posAcc.min ?? [0, 0, 0], max: posAcc.max ?? [0, 0, 0]};
      if (!posAcc.min || !posAcc.max) throw Error('Missing position bounds');
      const materialId = prim.material;
      const name = materialName(materialId);
      // Field scene mesh (only categories read by buildEveningField).
      if (fieldRelevant(name)) {
        const p = new Float32Array(posAcc.count * 3);
        p.set(new Float32Array(decoded[0].buffer, decoded[0].byteOffset + posAcc.byteOffset, posAcc.count * 3));
        const ia = indexOf(prim);
        const IType = ia.componentType === 5123 ? Uint16Array : Uint32Array;
        const srcView = ia.componentType === 5123 ? 2 : 3;
        const indices = new IType(ia.count);
        indices.set(new IType(decoded[srcView].buffer, decoded[srcView].byteOffset + ia.byteOffset, ia.count));
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new Float32BufferAttribute(p, 3));
        geometry.setIndex(new BufferAttribute(indices, 1));
        const material = new MeshBasicMaterial();
        material.name = name;
        let mesh3;
        if (instances) {
          mesh3 = new InstancedMesh(geometry, material, instances.length);
          for (let i = 0; i < instances.length; i++) mesh3.setMatrixAt(i, instances[i]);
          mesh3.instanceMatrix.needsUpdate = true;
          mesh3.matrixAutoUpdate = false;
          mesh3.matrix.copy(matrix);
        } else {
          mesh3 = new Mesh(geometry, material);
          mesh3.matrixAutoUpdate = false;
          mesh3.matrix.copy(matrix);
        }
        fieldMeshes.push(mesh3);
      }

      if (instances) continue;
      const category = categoryOf(name);
      const triCount = triCountOf(prim);
      if (category === 'static') {
        const {idx, pos} = primitiveReader(prim, decoded);
        const e = matrix.elements;
        const per = new Map();
        const boxByZone = new Map();
        for (let t = 0; t < triCount; t++) {
          // World AABB from the three vertices; static triangles go to every
          // cell they touch so floors, walls and slabs can never leave holes
          // when the neighbouring cell is not resident yet.
          const tbox = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
          for (const k of [0, 1, 2]) {
            const o = idx[t * 3 + k] * 3;
            const x = pos[o], y = pos[o + 1], z = pos[o + 2];
            const wx = e[0] * x + e[4] * y + e[8] * z + e[12];
            const wy = e[1] * x + e[5] * y + e[9] * z + e[13];
            const wz = e[2] * x + e[6] * y + e[10] * z + e[14];
            if (wx < tbox[0]) tbox[0] = wx; if (wx > tbox[3]) tbox[3] = wx;
            if (wy < tbox[1]) tbox[1] = wy; if (wy > tbox[4]) tbox[4] = wy;
            if (wz < tbox[2]) tbox[2] = wz; if (wz > tbox[5]) tbox[5] = wz;
          }
          const keys = [];
          if (Math.max(tbox[3] - tbox[0], tbox[5] - tbox[2]) > 48) keys.push('base');
          else {
            const eps = 1e-4;
            const ix0 = Math.floor((tbox[0] - ORIGIN_X + eps) / CELL);
            const ix1 = Math.floor((tbox[3] - ORIGIN_X - eps) / CELL);
            const iz0 = Math.floor((tbox[2] - ORIGIN_Z + eps) / CELL);
            const iz1 = Math.floor((tbox[5] - ORIGIN_Z - eps) / CELL);
            for (let b = 0; b < 3; b++) {
              const lo = b === 0 ? -1e9 : b === 1 ? BAND_LOW : BAND_HIGH;
              const hi = b === 0 ? BAND_LOW : b === 1 ? BAND_HIGH : 1e9;
              if (tbox[4] < lo - eps || tbox[1] > hi + eps) continue;
              for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) keys.push(ix + ',' + iz + ',' + b);
            }
            if (!keys.length) keys.push(cellKey((tbox[0] + tbox[3]) / 2, (tbox[1] + tbox[4]) / 2, (tbox[2] + tbox[5]) / 2));
          }
          for (const key of keys) {
            let list = per.get(key);
            if (!list) { list = []; per.set(key, list); }
            list.push(t);
            let box = boxByZone.get(key);
            if (!box) { box = {min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity]}; boxByZone.set(key, box); }
            for (let axis = 0; axis < 3; axis++) {
              if (tbox[axis] < box.min[axis]) box.min[axis] = tbox[axis];
              if (tbox[axis + 3] > box.max[axis]) box.max[axis] = tbox[axis + 3];
            }
          }
        }
        for (const [key, tris] of per) {
          const z = zone(key);
          expand(z, boxByZone.get(key));
          z.items.push({nodeId, meshIndex: node.mesh, matrix, pi, prim, materialId, tris, localBox});
        }
        continue;
      }

      // Connected-component primitive (props, doors, lockers).
      const {groups, idx, pos} = connectedComponents(posAcc, indexOf(prim), decoded);
      for (const group of groups) {
        // Local bounds from component vertices.
        const lmin = [Infinity, Infinity, Infinity], lmax = [-Infinity, -Infinity, -Infinity];
        for (const t of group) for (const k of [0, 1, 2]) {
          const o = idx[t * 3 + k] * 3;
          for (let axis = 0; axis < 3; axis++) {
            const value = pos[o + axis];
            if (value < lmin[axis]) lmin[axis] = value;
            if (value > lmax[axis]) lmax[axis] = value;
          }
        }
        const box = transformBox(matrix, lmin, lmax);
        const profile = propProfileFor(name);
        const record = {
          nodeId, meshIndex: node.mesh, matrix, pi, prim, materialId, tris: group, box, localBox: {min: lmin, max: lmax},
          category, name,
        };
        if (category === 'prop') {
          record.kind = profile ? 'prop' : 'hardware';
          record.family = profile?.id;
          record.exclusive = name === 'steel_black';
          record.profile = profile;
          propPieces.push(record);
        } else {
          doorPieces.push(record);
        }
      }
    }
  }

  // Join prop parts exactly like school-props.js groupPieces so no piece is
  // split across two zones. Boxes use the same {min:{x,y,z},max:{x,y,z}} shape.
  const clusterParent = [];
  const clusterOf = new Map();
  function find(i) { while (clusterParent[i] !== i) { clusterParent[i] = clusterParent[clusterParent[i]]; i = clusterParent[i]; } return i; }
  function unite(a, b) { a = find(a); b = find(b); if (a !== b) clusterParent[a] = b; }
  const propParts = propPieces.map((piece, id) => {
    clusterParent[id] = id;
    clusterOf.set(piece, id);
    return {
      id, kind: piece.kind, family: piece.family, exclusive: piece.exclusive,
      box: {min: {x: piece.box.min[0], y: piece.box.min[1], z: piece.box.min[2]}, max: {x: piece.box.max[0], y: piece.box.max[1], z: piece.box.max[2]}},
    };
  });
  if (propParts.length) {
    const limits = family => propProfiles.find(item => item.id === family);
    const grouping = groupPieces(propParts, {limits});
    // Accepted movable pieces stay whole. Rejected pieces are static in
    // school-props.js, so their individual components need not stay together
    // (a row of touching desks would otherwise become one huge cluster).
    for (const piece of grouping.pieces) {
      const ids = [...piece.parts, ...piece.hardware];
      for (const id of ids) unite(ids[0], id);
    }
  }
  // Door / glass / handle / locker parts assemble by touching world boxes.
  const doorOffset = propPieces.length;
  doorPieces.forEach((piece, i) => {
    const id = doorOffset + i;
    clusterParent.push(id);
    clusterOf.set(piece, id);
  });
  const spanOf = box => Math.max(box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]);
  if (process.env.NIS_SPATIAL_DEBUG) {
    const stats = new Map();
    for (const piece of doorPieces) {
      const row = stats.get(piece.name) ?? {count: 0, max: 0, over: 0, tris: 0};
      row.count++;
      row.max = Math.max(row.max, spanOf(piece.box));
      if (spanOf(piece.box) > 3.5) row.over++;
      row.tris += piece.tris.length;
      stats.set(piece.name, row);
    }
    if (process.env.NIS_SPATIAL_DEBUG === '2') console.log('door components:', [...stats].map(([name, row]) =>
      `${name}: n=${row.count} tris=${row.tris} maxSpan=${row.max.toFixed(2)} over3.5=${row.over}`).join('\n  '));
  }
  const isLocker = piece => LOCKER_RE.test(piece.name);
  // Loose glazing panels are static visuals unless they are the tiny inserts
  // that ride on a door leaf (room 305). Big panes must never chain doors.
  const isBigGlass = piece => piece.name === 'glass' && !(
    Math.abs((piece.box.max[1] - piece.box.min[1]) - .85) <= .02 &&
    Math.max(piece.box.max[0] - piece.box.min[0], piece.box.max[2] - piece.box.min[2]) <= .2);
  const clusterBox = id => {
    const box = {min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity]};
    for (const piece of doorPieces) {
      if (find(clusterOf.get(piece)) !== id) continue;
      for (let axis = 0; axis < 3; axis++) {
        box.min[axis] = Math.min(box.min[axis], piece.box.min[axis]);
        box.max[axis] = Math.max(box.max[axis], piece.box.max[axis]);
      }
    }
    return box;
  };
  doorPieces.forEach((piece, i) => {
    if (isLocker(piece) || isBigGlass(piece)) return;
    const id = doorOffset + i;
    for (let j = i + 1; j < doorPieces.length; j++) {
      const other = doorPieces[j];
      if (isLocker(other) || isBigGlass(other)) continue;
      // Two leaves only join if their boxes actually touch (double doors).
      const sameKind = piece.name === other.name;
      if (!boxOverlap(piece.box, other.box, sameKind ? .04 : .09)) continue;
      const a = find(id), b = find(doorOffset + j);
      if (a === b) continue;
      // Never grow a cluster beyond a couple of door widths.
      const merged = clusterBox(a), bb = clusterBox(b);
      for (let axis = 0; axis < 3; axis++) {
        merged.min[axis] = Math.min(merged.min[axis], bb.min[axis]);
        merged.max[axis] = Math.max(merged.max[axis], bb.max[axis]);
      }
      if (spanOf(merged) > 3.7) continue;
      unite(a, b);
    }
  });

  // A giant component (long glass balustrade, merged rail) is visual only and
  // can be cut per cell; everything else stays whole.
  const wholePieces = [], loosePieces = [];
  for (const piece of [...propPieces, ...doorPieces]) {
    // A single component longer than a door bay is a baked rail/balustrade/
    // handrail, never a movable prop or one door: cut it per cell.
    if (spanOf(piece.box) > 4.0) loosePieces.push(piece);
    else wholePieces.push(piece);
  }
  for (const piece of loosePieces) {
    const {idx, pos} = primitiveReader(piece.prim, decoded);
    const e = piece.matrix.elements;
    const per = new Map();
    for (const t of piece.tris) {
      const oa = idx[t * 3] * 3, ob = idx[t * 3 + 1] * 3, oc = idx[t * 3 + 2] * 3;
      const lx = (pos[oa] + pos[ob] + pos[oc]) / 3, ly = (pos[oa + 1] + pos[ob + 1] + pos[oc + 1]) / 3, lz = (pos[oa + 2] + pos[ob + 2] + pos[oc + 2]) / 3;
      const X = e[0] * lx + e[4] * ly + e[8] * lz + e[12];
      const Y = e[1] * lx + e[5] * ly + e[9] * lz + e[13];
      const Z = e[2] * lx + e[6] * ly + e[10] * lz + e[14];
      const key = cellKey(X, Y, Z);
      let entry = per.get(key);
      if (!entry) per.set(key, entry = {tris: [], box: {min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity]}});
      entry.tris.push(t);
      for (const offset of [oa, ob, oc]) {
        const x = pos[offset], y = pos[offset + 1], z = pos[offset + 2];
        const wx = e[0] * x + e[4] * y + e[8] * z + e[12];
        const wy = e[1] * x + e[5] * y + e[9] * z + e[13];
        const wz = e[2] * x + e[6] * y + e[10] * z + e[14];
        if (wx < entry.box.min[0]) entry.box.min[0] = wx; if (wx > entry.box.max[0]) entry.box.max[0] = wx;
        if (wy < entry.box.min[1]) entry.box.min[1] = wy; if (wy > entry.box.max[1]) entry.box.max[1] = wy;
        if (wz < entry.box.min[2]) entry.box.min[2] = wz; if (wz > entry.box.max[2]) entry.box.max[2] = wz;
      }
    }
    for (const [key, entry] of per) {
      const z = zone(key);
      expand(z, entry.box);
      z.items.push({...piece, tris: entry.tris, box: entry.box});
    }
  }

  // Assign every component cluster to one zone by its combined world centre.
  const clusterBoxes = new Map(), clusterMembers = new Map();
  for (const piece of wholePieces) {
    const c = find(clusterOf.get(piece));
    let box = clusterBoxes.get(c);
    if (!box) clusterBoxes.set(c, box = {min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity]});
    for (let axis = 0; axis < 3; axis++) {
      box.min[axis] = Math.min(box.min[axis], piece.box.min[axis]);
      box.max[axis] = Math.max(box.max[axis], piece.box.max[axis]);
    }
    if (!clusterMembers.has(c)) clusterMembers.set(c, []);
    clusterMembers.get(c).push(piece);
  }
  if (process.env.NIS_SPATIAL_DEBUG) {
    const rows = [...clusterMembers.entries()].map(([c, list]) => ({list, box: clusterBoxes.get(c)}));
    console.log('component pieces', propPieces.length, 'prop,', doorPieces.length, 'door/locker, loose', loosePieces.length,
      'clusters', clusterMembers.size, 'largest by count', [...rows].sort((a, b) => b.list.length - a.list.length).slice(0, 4).map(r => r.list.length).join(','));
    for (const r of [...rows].sort((a, b) => b.list.length - a.list.length).slice(0, 4)) {
      const counts = new Map();
      for (const p of r.list) counts.set(p.name, (counts.get(p.name) ?? 0) + 1);
      console.log('  big cluster', r.list.length, 'pieces', [...counts].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, c]) => `${n}×${c}`).join(' | '),
        'span', spanOf(r.box).toFixed(2), 'box', r.box.min.map(v => +v.toFixed(1)), r.box.max.map(v => +v.toFixed(1)));
    }
  }

  // The verified twin-leaf atrium assembly needs its Values panel and both
  // leaves in one model for fitPairedAtriumAssembly; keep that small cluster
  // together even though they do not touch.
  const panelPieces = [...clusterMembers.values()].flat().filter(piece => piece.name === 'values_panel');
  const panelBox = panelPieces.length ? panelPieces.reduce((box, piece) => {
    for (let axis = 0; axis < 3; axis++) {
      box.min[axis] = Math.min(box.min[axis], piece.box.min[axis]);
      box.max[axis] = Math.max(box.max[axis], piece.box.max[axis]);
    }
    return box;
  }, {min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity]}) : null;
  const panelZoneKey = panelBox ? cellKey((panelBox.min[0] + panelBox.max[0]) / 2, (panelBox.min[1] + panelBox.max[1]) / 2, (panelBox.min[2] + panelBox.max[2]) / 2) : null;
  const isDoorMaterial = piece => DOOR_MATERIALS.has(piece.name);
  for (const [c, members] of clusterMembers) {
    const box = clusterBoxes.get(c);
    let key = cellKey((box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2);
    if (panelBox && key !== panelZoneKey && members.some(isDoorMaterial) &&
        boxOverlap(box, panelBox, 3.4) &&
        box.min[1] <= panelBox.max[1] + .8 && box.max[1] >= panelBox.min[1] - .8) {
      if (process.env.NIS_SPATIAL_DEBUG) console.log('  atrium pull', [...new Set(members.map(p => p.name))].join(' | '),
        'box', box.min.map(v => +v.toFixed(1)), box.max.map(v => +v.toFixed(1)));
      key = panelZoneKey;
    }
    const z = zone(key);
    for (const member of members) {
      expand(z, member.box);
      z.items.push(member);
    }
  }

  // Helper attached after definition (hoisted function declaration).
  function primitiveReader(prim, views) {
    const posAcc = accessor(prim.attributes.POSITION);
    const idxAcc = indexOf(prim);
    const pos = new Float32Array(views[0].buffer, views[0].byteOffset + posAcc.byteOffset, posAcc.count * 3);
    let idx;
    if (idxAcc.componentType === 5123) idx = new Uint16Array(views[2].buffer, views[2].byteOffset + idxAcc.byteOffset, idxAcc.count);
    else idx = new Uint32Array(views[3].buffer, views[3].byteOffset + idxAcc.byteOffset, idxAcc.count);
    return {idx, pos};
  }

  // ---- Encode one self-contained GLB per zone ----
  const folder = 'maps/zones-' + map.geometry.sha256.slice(0, 16) + '/';

  function encodeZone(z) {
    // Local materials, textures, images.
    const materialOrder = [], materialMap = new Map();
    const imageOrder = [], imageMap = new Map();
    const textureOrder = [], textureMap = new Map();
    const localMaterials = [], localTextures = [];
    const addImage = globalImage => {
      if (!imageMap.has(globalImage)) { imageMap.set(globalImage, imageOrder.length); imageOrder.push(globalImage); }
    };
    const allMaterials = new Set();
    for (const item of z.items) allMaterials.add(item.materialId);
    for (const entry of z.instances.values()) for (const prim of entry.prims) allMaterials.add(prim.materialId);
    for (const globalMaterial of allMaterials) {
      materialMap.set(globalMaterial, materialOrder.length);
      materialOrder.push(globalMaterial);
    }
    for (const globalMaterial of materialOrder) {
      const clone = JSON.parse(JSON.stringify(g.materials[globalMaterial]));
      const remap = node => {
        if (!node || typeof node !== 'object') return;
        for (const [key, value] of Object.entries(node)) {
          if (key.endsWith('Texture') && Number.isInteger(value?.index)) {
            const globalTexture = value.index;
            let localTexture = textureMap.get(globalTexture);
            if (localTexture === undefined) {
              localTexture = textureOrder.length;
              textureMap.set(globalTexture, localTexture);
              textureOrder.push(globalTexture);
              const source = g.textures[globalTexture]?.source;
              if (!Number.isInteger(source)) throw Error('Texture without source');
              addImage(source);
            }
            value.index = localTexture;
          } else remap(value);
        }
      };
      remap(clone);
      localMaterials.push(clone);
    }
    for (const globalTexture of textureOrder) {
      const texture = JSON.parse(JSON.stringify(g.textures[globalTexture]));
      texture.source = imageMap.get(g.textures[globalTexture].source);
      localTextures.push(texture);
    }

    const views = [], binChunks = [], accessors = [];
    let binOffset = 0, rawOffset = 0;
    function appendBin(data) {
      const offset = align4(binOffset);
      if (offset > binOffset) binChunks.push(Buffer.alloc(offset - binOffset));
      binChunks.push(data);
      binOffset = offset + data.length;
      return offset;
    }
    function addCompressedView(rawLength, stride, mode, filter, count, compressed, target, strideJson) {
      const rawStart = align4(rawOffset);
      rawOffset = rawStart + rawLength;
      const offset = appendBin(compressed);
      const ext = {buffer: 0, byteOffset: offset, byteLength: compressed.length, byteStride: stride, mode, count};
      if (filter) ext.filter = filter;
      const entry = {buffer: 1, byteOffset: rawStart, byteLength: rawLength};
      if (strideJson) entry.byteStride = stride;
      if (target) entry.target = target;
      entry.extensions = {EXT_meshopt_compression: ext};
      views.push(entry);
      return views.length - 1;
    }

    // One shared compressed view per attribute across the whole zone.
    const streamDefs = {
      pos: {type: Float32Array, stride: 12, mode: 'ATTRIBUTES', filter: 'EXPONENTIAL', exp: true, target: 34962, strideJson: true},
      norm: {type: Uint8Array, stride: 4, mode: 'ATTRIBUTES', target: 34962, strideJson: true},
      uv0: {type: Uint8Array, stride: 4, mode: 'ATTRIBUTES', target: 34962, strideJson: true},
      uv1: {type: Uint8Array, stride: 4, mode: 'ATTRIBUTES', target: 34962, strideJson: true},
      color: {type: Uint8Array, stride: 4, mode: 'ATTRIBUTES', target: 34962, strideJson: true},
      idx16: {type: Uint16Array, stride: 2, mode: 'TRIANGLES', target: 34963},
      idx32: {type: Uint32Array, stride: 4, mode: 'TRIANGLES', target: 34963},
      trn: {type: Float32Array, stride: 12, mode: 'ATTRIBUTES', target: 34962},
      rot: {type: Int16Array, stride: 8, mode: 'ATTRIBUTES', target: 34962},
      scl: {type: Float32Array, stride: 12, mode: 'ATTRIBUTES', target: 34962},
    };
    const streams = {};
    for (const [name, def] of Object.entries(streamDefs)) {
      streams[name] = {def, chunks: [], count: 0, accessors: []};
    }
    function streamAccessor(name, accessor) {
      const stream = streams[name];
      accessor.bufferView = -1;
      accessor.byteOffset = stream.count * stream.def.stride;
      accessors.push(accessor);
      const index = accessors.length - 1;
      stream.accessors.push(index);
      return index;
    }
    const decodedView = acc => decoded[acc.bufferView];

    function encodeGeometry(items) {
      const metas = [];
      for (const item of items) {
        const prim = item.prim;
        const posAcc = accessor(prim.attributes.POSITION);
        const indexAcc = indexOf(prim);
        const triCount = indexAcc.count / 3;
        const triList = item.tris ?? Array.from({length: triCount}, (_, i) => i);
        const oldToNew = new Map(), usedOld = [];
        const remapped = new Uint32Array(triList.length * 3);
        const srcIdx = indexAcc.componentType === 5123
          ? new Uint16Array(decoded[indexAcc.bufferView].buffer, decoded[indexAcc.bufferView].byteOffset + indexAcc.byteOffset, indexAcc.count)
          : new Uint32Array(decoded[indexAcc.bufferView].buffer, decoded[indexAcc.bufferView].byteOffset + indexAcc.byteOffset, indexAcc.count);
        let cursor = 0;
        for (const t of triList) {
          for (let j = 0; j < 3; j++) {
            const old = srcIdx[t * 3 + j];
            let mapped = oldToNew.get(old);
            if (mapped === undefined) { mapped = usedOld.length; oldToNew.set(old, mapped); usedOld.push(old); }
            remapped[cursor++] = mapped;
          }
        }
        const vcount = usedOld.length;
        const posRawView = decodedView(posAcc);
        const posRaw = new Float32Array(posRawView.buffer, posRawView.byteOffset + posAcc.byteOffset, posAcc.count * 3);
        const posOut = new Float32Array(vcount * 3);
        for (let i = 0; i < vcount; i++) {
          const o = usedOld[i] * 3;
          posOut[i * 3] = posRaw[o]; posOut[i * 3 + 1] = posRaw[o + 1]; posOut[i * 3 + 2] = posRaw[o + 2];
        }
        const localMin = [Infinity, Infinity, Infinity], localMax = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < vcount; i++) for (let a = 0; a < 3; a++) {
          const value = posOut[i * 3 + a];
          if (value < localMin[a]) localMin[a] = value;
          if (value > localMax[a]) localMax[a] = value;
        }
        streams.pos.chunks.push(posOut);
        const attrs = {};
        attrs.POSITION = streamAccessor('pos', {bufferView: -1, byteOffset: 0, componentType: 5126, count: vcount, type: 'VEC3', min: localMin, max: localMax});
        streams.pos.count += vcount;

        const copyAttribute = (propName, streamName, componentType, normalized, itemSize, type, stride) => {
          if (prim.attributes[propName] === undefined) return;
          const acc = accessor(prim.attributes[propName]);
          const raw = decodedView(acc);
          const out = new Uint8Array(vcount * stride);
          for (let i = 0; i < vcount; i++) {
            const o = raw.byteOffset + acc.byteOffset + usedOld[i] * stride;
            out.set(raw.subarray(o, o + stride), i * stride);
          }
          streams[streamName].chunks.push(out);
          const descriptor = {bufferView: -1, byteOffset: 0, componentType, count: vcount, type};
          if (normalized) descriptor.normalized = true;
          attrs[propName] = streamAccessor(streamName, descriptor);
          streams[streamName].count += vcount;
        };
        copyAttribute('NORMAL', 'norm', 5120, true, 'VEC3', 4);
        copyAttribute('TEXCOORD_0', 'uv0', 5123, true, 'VEC2', 4);
        copyAttribute('TEXCOORD_1', 'uv1', 5123, true, 'VEC2', 4);
        copyAttribute('COLOR_0', 'color', 5121, true, 'VEC4', 4);

        let idxAccessor;
        if (vcount <= 65536) {
          const out = new Uint16Array(remapped);
          streams.idx16.chunks.push(out);
          idxAccessor = streamAccessor('idx16', {bufferView: -1, byteOffset: 0, componentType: 5123, count: out.length, type: 'SCALAR'});
          streams.idx16.count += out.length;
        } else {
          const out = new Uint32Array(remapped);
          streams.idx32.chunks.push(out);
          idxAccessor = streamAccessor('idx32', {bufferView: -1, byteOffset: 0, componentType: 5125, count: out.length, type: 'SCALAR'});
          streams.idx32.count += out.length;
        }
        metas.push({attrs, indices: idxAccessor, material: materialMap.get(item.materialId)});
      }
      return metas;
    }
    function cleanAttrs(attrs) {
      const out = {};
      for (const [key, value] of Object.entries(attrs)) if (value !== undefined) out[key] = value;
      return out;
    }
    function finalizeStreams() {
      for (const [name, stream] of Object.entries(streams)) {
        if (!stream.count) continue;
        const def = stream.def;
        const raw = concatTyped(stream.chunks, def.type);
        let payload, filter = def.filter;
        if (def.exp) {
          const filtered = Encoder.encodeFilterExp(raw, stream.count, def.stride, 16, 'SharedVector');
          payload = Buffer.from(Encoder.encodeGltfBuffer(filtered, stream.count, def.stride, 'ATTRIBUTES'));
        } else if (def.mode === 'TRIANGLES') {
          payload = Buffer.from(Encoder.encodeGltfBuffer(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength), stream.count, def.stride, 'TRIANGLES'));
        } else {
          payload = Buffer.from(Encoder.encodeGltfBuffer(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength), stream.count, def.stride, 'ATTRIBUTES'));
        }
        const view = addCompressedView(stream.count * def.stride, def.stride, def.mode, filter, stream.count,
          payload, def.target, Boolean(def.strideJson));
        for (const accessorIndex of stream.accessors) accessors[accessorIndex].bufferView = view;
      }
    }

    // Build nodes. Non-instanced items are merged per (node, primitive) so a
    // primitive split into several same-zone components stays one draw.
    const byNode = new Map();
    for (const item of z.items) {
      if (!byNode.has(item.nodeId)) byNode.set(item.nodeId, []);
      byNode.get(item.nodeId).push(item);
    }
    const nodeOrderList = order.filter(id => byNode.has(id) || z.instances.has(id));
    const meshes = [], nodes = [], sceneNodesOut = [];
    for (const nodeId of nodeOrderList) {
      const originalNode = g.nodes[nodeId];
      const worldMatrix = world.get(nodeId);
      const isIdentity = new Matrix4().copy(worldMatrix).equals(identity);
      if (z.instances.has(nodeId)) {
        const entry = z.instances.get(nodeId);
        const prims = [];
        for (const instPrim of entry.prims) {
          const metas = encodeGeometry([{prim: instPrim.prim, tris: null, materialId: instPrim.materialId}]);
          prims.push({attributes: cleanAttrs(metas[0].attrs), indices: metas[0].indices, material: metas[0].material});
        }
        const seen = entry.instances;
        const trn = new Float32Array(seen.length * 3), rot = new Int16Array(seen.length * 4), scl = new Float32Array(seen.length * 3);
        const inst = originalNode.extensions.EXT_mesh_gpu_instancing;
        const ta = accessor(inst.attributes.TRANSLATION), ra = accessor(inst.attributes.ROTATION), sa = accessor(inst.attributes.SCALE);
        const trView = decoded[ta.bufferView], roView = decoded[ra.bufferView], scView = decoded[sa.bufferView];
        const trBuf = new Float32Array(trView.buffer, trView.byteOffset + ta.byteOffset, ta.count * 3);
        const roBuf = new Int16Array(roView.buffer, roView.byteOffset + ra.byteOffset, ra.count * 4);
        const scBuf = new Float32Array(scView.buffer, scView.byteOffset + sa.byteOffset, sa.count * 3);
        seen.forEach((instanceIndex, i) => {
          for (let k = 0; k < 3; k++) { trn[i * 3 + k] = trBuf[instanceIndex * 3 + k]; scl[i * 3 + k] = scBuf[instanceIndex * 3 + k]; }
          for (let k = 0; k < 4; k++) rot[i * 4 + k] = roBuf[instanceIndex * 4 + k];
        });
        streams.trn.chunks.push(trn);
        streams.rot.chunks.push(rot);
        streams.scl.chunks.push(scl);
        const tAcc = streamAccessor('trn', {bufferView: -1, byteOffset: 0, componentType: 5126, count: seen.length, type: 'VEC3'});
        const rAcc = streamAccessor('rot', {bufferView: -1, byteOffset: 0, componentType: 5122, normalized: true, count: seen.length, type: 'VEC4'});
        const sAcc = streamAccessor('scl', {bufferView: -1, byteOffset: 0, componentType: 5126, count: seen.length, type: 'VEC3'});
        streams.trn.count += seen.length;
        streams.rot.count += seen.length;
        streams.scl.count += seen.length;
        const meshIndex = meshes.length;
        meshes.push({primitives: prims});
        const nodeJson = {mesh: meshIndex, extensions: {EXT_mesh_gpu_instancing: {attributes: {TRANSLATION: tAcc, ROTATION: rAcc, SCALE: sAcc}}}};
        if (!isIdentity) nodeJson.matrix = worldMatrix.toArray();
        nodes.push(nodeJson);
        sceneNodesOut.push(nodes.length - 1);
        continue;
      }
      const items = byNode.get(nodeId);
      const merged = new Map();
      for (const item of items) {
        const existing = merged.get(item.pi);
        if (!existing) merged.set(item.pi, {...item, tris: item.tris ? [...item.tris] : item.tris});
        else if (existing.tris && item.tris) for (const t of item.tris) existing.tris.push(t);
      }
      const ordered = [...merged.entries()].sort((a, b) => a[0] - b[0]).map(entry => entry[1]);
      const metas = encodeGeometry(ordered);
      const primitives = metas.map(meta => ({attributes: cleanAttrs(meta.attrs), indices: meta.indices, material: meta.material}));
      const meshIndex = meshes.length;
      meshes.push({primitives});
      const nodeJson = {mesh: meshIndex};
      if (!isIdentity) nodeJson.matrix = worldMatrix.toArray();
      nodes.push(nodeJson);
      sceneNodesOut.push(nodes.length - 1);
    }
    finalizeStreams();

    // Embedded preview images used by this zone.
    const images = [];
    for (const globalImage of imageOrder) {
      const original = g.images[globalImage];
      const view = g.bufferViews[original.bufferView];
      const data = Buffer.from(bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength));
      const offset = appendBin(data);
      views.push({buffer: 0, byteOffset: offset, byteLength: data.length});
      const image = {mimeType: original.mimeType, bufferView: views.length - 1};
      if (original.name !== undefined) image.name = original.name;
      images.push(image);
    }

    // Fallback buffer length: max raw end (never downloaded when extension is supported).
    const fallbackLength = Math.max(rawOffset, 4);
    const gltf = {
      asset: {version: '2.0', generator: 'NIS Files spatial zones'},
      scene: 0,
      scenes: [{nodes: sceneNodesOut}],
      nodes,
      meshes,
      materials: localMaterials,
      textures: localTextures,
      samplers: g.samplers ?? [],
      images,
      accessors,
      bufferViews: views,
      buffers: [{byteLength: binOffset}, {byteLength: fallbackLength, extensions: {EXT_meshopt_compression: {fallback: true}}}],
      extensionsUsed: g.extensionsUsed,
      extensionsRequired: g.extensionsRequired,
    };
    const binBuf = Buffer.concat(binChunks, binOffset);
    gltf.buffers[0].byteLength = binBuf.length;
    let triangles = 0;
    for (const item of z.items) triangles += item.tris?.length ?? 0;
    for (const entry of z.instances.values()) for (const instPrim of entry.prims)
      triangles += indexOf(instPrim.prim).count / 3 * entry.instances.length;
    return {
      bytes: writeGlb(gltf, binBuf),
      images: imageOrder,
      materials: materialOrder,
      triangles,
      primitives: meshes.reduce((sum, mesh) => sum + mesh.primitives.length, 0),
      gltf,
    };
  }

  // Deterministic zone output.
  const zoneManifest = [];
  const zoneFiles = new Map();
  for (const key of [...zones.keys()].sort()) {
    const z = zones.get(key);
    const built = encodeZone(z);
    const digest = sha(built.bytes);
    const fileName = 'zone-' + key.replace(/,/g, '_') + '-' + digest.slice(0, 12) + '.glb';
    const url = folder + fileName;
    zoneFiles.set(fileName, built.bytes);
    zoneManifest.push({
      id: key, cell: key === 'base' ? null : parseKey(key), bounds: [...z.min.map(v => Math.round(v * 1000) / 1000), ...z.max.map(v => Math.round(v * 1000) / 1000)],
      url, bytes: built.bytes.length, sha256: digest,
      images: built.images.map(global => global),
      triangles: built.triangles,
      primitives: built.primitives,
    });
  }

  // ---- Bake the evening light field from the complete school ----
  const fieldMeshesAll = fieldMeshes;
  const fieldGroup = new Group();
  for (const mesh of fieldMeshesAll) fieldGroup.add(mesh);
  fieldGroup.updateMatrixWorld(true);
  const field = buildEveningField(fieldGroup);
  const fieldBytes = Buffer.from(field.texture.image.data);
  const landmarks = {};
  {
    const box = new Box3();
    for (const mesh of fieldMeshes) {
      const name = mesh.material?.name ?? '';
      const venue = name === 'hall_maple' ? 'hall' : name.includes('спортивное покрытие') ? 'gym' : null;
      if (!venue) continue;
      mesh.geometry.computeBoundingBox();
      if (mesh.isInstancedMesh) {
        for (let i = 0; i < mesh.count; i++) {
          const m = new Matrix4(); mesh.getMatrixAt(i, m);
          m.premultiply(mesh.matrixWorld);
          box.copy(mesh.geometry.boundingBox).applyMatrix4(m);
          if (!landmarks[venue]) landmarks[venue] = box.clone(); else landmarks[venue].union(box);
        }
      } else {
        box.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
        if (!landmarks[venue]) landmarks[venue] = box.clone(); else landmarks[venue].union(box);
      }
    }
  }
  const meta = {
    width: 560, rows: 392, scale: 4,
    anchors: field.anchors.map(v => v.toArray()),
    bulbs: field.bulbs.map(v => v.toArray()),
    landmarks: Object.fromEntries(Object.entries(landmarks).map(([id, box]) => [id, [box.min.toArray(), box.max.toArray()]])),
  };
  const metaBytes = Buffer.from(JSON.stringify(meta));
  const header = Buffer.alloc(4);
  header.writeUInt32LE(metaBytes.length, 0);
  const rawField = Buffer.concat([header, metaBytes, fieldBytes]);
  const packedField = deflateSync(rawField, {level: 9});
  const fieldHash = sha(packedField);
  const fieldUrl = folder + 'field-' + fieldHash.slice(0, 16) + '.bin';
  zoneFiles.set('field-' + fieldHash.slice(0, 16) + '.bin', packedField);
  const manifest = {
    schemaVersion: 1,
    mapVersion: map.version,
    geometrySha256: map.geometry.sha256,
    sourceBytes: map.geometry.bytes,
    cell: CELL, bands: [BAND_LOW, BAND_HIGH], origin: [ORIGIN_X, ORIGIN_Z],
    field: {url: fieldUrl, bytes: packedField.length, sha256: fieldHash, encoding: 'deflate',
      rawBytes: rawField.length, width: meta.width, rows: meta.rows},
    zones: zoneManifest,
  };
  const json = JSON.stringify(manifest) + '\n';
  const manifestHash = sha(json);
  if (project?.pin && manifestHash !== project.pin) {
    throw Error('v101 spatial manifest digest mismatch: ' + manifestHash);
  }
  const zonePath = dist('maps/zones-v1-' + map.geometry.sha256.slice(0, 16) + '.json');
  if (check) {
    if (!Buffer.from(json).equals(await readFile(zonePath))) throw Error('Stale spatial manifest: ' + zonePath);
    const existing = new Set(await readdir(dist(folder)));
    for (const [name, bytes] of zoneFiles) {
      if (!existing.has(name)) throw Error('Missing spatial zone asset: ' + name);
      if (!bytes.equals(await readFile(dist(folder + name)))) throw Error('Stale spatial zone asset: ' + name);
      existing.delete(name);
    }
    if (existing.size) throw Error('Stale spatial asset: ' + [...existing][0]);
  } else {
    await mkdir(dist(folder), {recursive: true});
    const keep = new Set(zoneFiles.keys());
    for (const name of await readdir(dist(folder))) if (!keep.has(name)) await unlink(dist(folder + name));
    await Promise.all([...zoneFiles].map(([name, bytes]) => writeFile(dist(folder + name), bytes)));
    await writeFile(zonePath, json);
  }
  console.log(`Verified v101 spatial zones: ${zoneManifest.length} zones, ${(zoneManifest.reduce((sum, z) => sum + z.bytes, 0) / 1024).toFixed(0)} KiB geometry, field ${(packedField.length / 1024).toFixed(0)} KiB, manifest ${manifestHash.slice(0, 12)}.`);
  return {manifest, manifestHash};
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await buildV101Spatial(fileURLToPath(new URL('../', import.meta.url)), {check: process.argv.includes('--check')});
}
