// A picture lies on a locker door .2 millimetres above its paint, a kick plate in
// one plane with the door, and from afar, or once the positions are rounded, the
// two show through each other in shreds. Every flat patch that lies closer than
// that to another paint is lifted here; the sides of what it belongs to stretch
// along. Where both share one plane, prints go on top and walls to the bottom, a
// table covers its frame; then the smaller patch. A floor stays where it is: the
// walls that end in it are lowered instead.
//   node tools/lift-layers.mjs culled.glb lifted.glb
import {readFile, writeFile} from 'node:fs/promises';
import {DoubleSide, Ray} from 'three';
import {treeOf} from './cull-grid.mjs';
import {readAccessor, readGlb, writeGlb} from './raw-glb.mjs';

const apart = .0005, most = .002;                            // metres: wanted, and as far as a patch may go
const plane = .00005, threshold = .0003;                    // what counts as one plane: for all, and for a floor with the top of a wall
const top = 3;                                              // square metres; larger than that is no top of a wall
const print = /^листы|signage|paper|label|print|poster|указатель|печать|clock|way0|alarm|kaspi|smart/i;
const wall = /^(wall|room_|column|brick|panel|roof|coping|band|soffit)|стены|штукатурка/i, frame = /steel|alumin|stainless|frame|jamb/i;

// Who covers whom when two patches share a plane.
function rank(name, up) {
  if (print.test(name)) return 4;
  if (up > .9 ? /^(floor|stair|paving)/.test(name) : up < -.9 && /^ceiling/.test(name)) return 3;
  return wall.test(name) ? 0 : up > .9 && frame.test(name) ? 1 : 2;
}

function flatPatches({position, index}) {
  const corners = new Map(), parent = [], patches = new Map(), of = new Int32Array(index.length / 3), normals = new Float32Array(index.length), place = new Int32Array(position.length / 3);
  const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let i = 0; i < place.length; i++) {
    const key = position[i * 3] + ',' + position[i * 3 + 1] + ',' + position[i * 3 + 2];
    if (!corners.has(key)) corners.set(key, corners.size);
    place[i] = corners.get(key);
  }
  for (let t = 0; t < of.length; t++) {
    const [a, b, c] = [0, 1, 2].map(k => index[t * 3 + k] * 3), ux = position[b] - position[a], uy = position[b + 1] - position[a + 1], uz = position[b + 2] - position[a + 2];
    const vx = position[c] - position[a], vy = position[c + 1] - position[a + 1], vz = position[c + 2] - position[a + 2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const length = Math.hypot(x, y, z);
    of[t] = -1;
    if (length < 2e-8) continue;                             // a splinter has no side
    x /= length; y /= length; z /= length;
    normals.set([x, y, z], t * 3);
    const own = parent.push(parent.length) - 1, flat = [x, y, z].map(value => Math.round(value * 500)).join() + ',' + Math.round((x * position[a] + y * position[a + 1] + z * position[a + 2]) * 4000);
    for (const corner of [a, b, c]) {
      const key = place[corner / 3] + ':' + flat;
      if (patches.has(key)) parent[find(own)] = find(patches.get(key)); else patches.set(key, own);
    }
    of[t] = own;
  }
  for (let t = 0; t < of.length; t++) if (of[t] >= 0) of[t] = find(of[t]);
  return {of, normals, place};
}

// The parts share one space: the whole school, or one table of many alike.
function lift(parts) {
  const total = parts.reduce((sum, part) => sum + part.index.length / 3, 0), soup = new Float32Array(total * 9), owner = new Uint16Array(total), patch = new Int32Array(total), normal = new Float32Array(total * 3);
  const areas = new Map(), shift = new Map(), relations = new Map(), ups = new Map(), keys = 2 ** 21;
  if (total >= keys) throw Error('More triangles than the pairs can be numbered by');
  let at = 0;
  parts.forEach((part, number) => {
    Object.assign(part, flatPatches(part), {first: at});
    for (let t = 0; t < part.of.length; t++, at++) {
      owner[at] = number;
      patch[at] = part.of[t] < 0 ? -1 : part.of[t] += part.first;   // a number of its own in the whole space
      for (let k = 0; k < 3; k++) soup.set(part.position.subarray(part.index[t * 3 + k] * 3, part.index[t * 3 + k] * 3 + 3), at * 9 + k * 3);
      normal.set(part.normals.subarray(t * 3, t * 3 + 3), at * 3);
      if (patch[at] < 0) continue;
      const [ux, uy, uz, vx, vy, vz] = [0, 1, 2, 3, 4, 5].map(k => soup[at * 9 + 3 + k] - soup[at * 9 + k % 3]), key = patch[at];
      ups.set(key, part.normals[t * 3 + 1]);
      areas.set(key, (areas.get(key) ?? 0) + Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2);
    }
  });
  const tree = treeOf(soup), order = tree.geometry.index.array, ray = new Ray();
  const over = threshold * 1.5, far = over + apart + most;         // what lies deeper cannot come up to a patch
  // One paint looks the same in both. The plain ones differ by the colour of their corners, sheets of pictures by the place in the sheet.
  const colour = t => { const {colours, index, first} = parts[owner[t]], i = colours && index[(t - first) * 3] * 4; return colours ? [colours[i], colours[i + 1], colours[i + 2]] : []; };
  const alike = (a, b) => {
    if (patch[a] === patch[b]) return true;
    if (parts[owner[a]].name !== parts[owner[b]].name || parts[owner[a]].name.startsWith('листы')) return false;
    const other = colour(b);
    return colour(a).every((value, i) => Math.abs(value - other[i]) < .012);
  };
  const heights = new Map();                                 // of one patch over the other, seen along the side of the first
  const note = (own, other, same, height) => {
    const first = own < other, key = first ? own * keys + other : other * keys + own;
    const value = same && !first ? -height : height, known = heights.get(key);
    if (!known) heights.set(key, {a: Math.min(own, other), b: Math.max(own, other), same, low: value, high: value, sum: value, count: 1});
    else { known.low = Math.min(known.low, value); known.high = Math.max(known.high, value); known.sum += value; known.count++; }
  };
  for (let t = 0; t < total; t++) {
    if (patch[t] < 0) continue;
    const nx = normal[t * 3], ny = normal[t * 3 + 1], nz = normal[t * 3 + 2], me = patch[t], o = t * 9;
    const size = Math.max(...[[0, 3], [3, 6], [6, 0]].map(([a, b]) => Math.hypot(soup[o + a] - soup[o + b], soup[o + a + 1] - soup[o + b + 1], soup[o + a + 2] - soup[o + b + 2])));
    const steps = Math.min(24, 1 + Math.ceil(size / .15));  // a small thing under a large face must be met as well
    for (let i = 0; i < steps; i++) for (let j = 0; j < steps - i; j++) {
      const u = (i + 1 / 3) / steps, v = (j + 1 / 3) / steps, w = 1 - u - v;
      ray.origin.set(soup[o] * w + soup[o + 3] * u + soup[o + 6] * v + nx * over, soup[o + 1] * w + soup[o + 4] * u + soup[o + 7] * v + ny * over, soup[o + 2] * w + soup[o + 5] * u + soup[o + 8] * v + nz * over);
      ray.direction.set(-nx, -ny, -nz);
      for (const hit of tree.raycast(ray, DoubleSide, 0, far)) {
        const other = Math.floor(order[hit.faceIndex * 3] / 3);
        if (patch[other] < 0 || alike(t, other)) continue;
        const facing = nx * normal[other * 3] + ny * normal[other * 3 + 1] + nz * normal[other * 3 + 2];
        if (facing < .9995 && !(facing < -.9995 && (parts[owner[other]].both || parts[owner[t]].both))) continue;
        const height = hit.distance - over;
        if (height < apart * 2) note(me, patch[other], facing > 0, height);
      }
    }
  }
  const relate = (top, bottom, height, way = 1) => {
    if (!relations.has(top)) relations.set(top, new Map());
    relations.get(top).set(bottom, {height, way});
  };
  const walls = new Map();
  for (const {a, b, same, low, high, sum, count} of heights.values()) {
    const smaller = areas.get(a) !== areas.get(b) ? areas.get(a) < areas.get(b) : a < b, middle = sum / count;
    // Back to back: whichever goes out along its own side parts them for good.
    if (!same) { if (low > -plane && low < apart) relate(smaller ? a : b, smaller ? b : a, low, -1); continue; }
    const [mine, its] = [a, b].map(key => rank(parts[owner[key]].name, ups.get(key))), wall = mine === 3 ? b : a;
    const covers = Math.abs(middle) > plane ? middle > 0 : mine !== its ? mine > its : smaller;
    if (Math.max(mine, its) === 3 && Math.min(mine, its) < 2 && areas.get(wall) < top) {
      if (!walls.has(wall)) walls.set(wall, []);
      walls.get(wall).push({floor: mine === 3 ? a : b, sunk: mine === 3 ? low : -high});
    } else if (covers) { if (low < apart) relate(a, b, low); } else if (-high < apart) relate(b, a, -high);
  }
  for (const [wall, floors] of walls) {
    const sunk = Math.min(...floors.map(floor => floor.sunk));
    if (sunk > -threshold) { if (sunk < apart) shift.set(wall, sunk - apart); relations.delete(wall); }
    else for (const floor of floors) if (floor.sunk < -plane) relate(wall, floor.floor, -floor.sunk); else relate(floor.floor, wall, floor.sunk);
  }
  for (let round = 0, moved = true; round < 200 && moved; round++) {
    moved = false;
    for (const [top, below] of relations) for (const [bottom, {height, way}] of below) {
      const wanted = Math.min(most, (shift.get(bottom) ?? 0) * way + apart - height);
      if (wanted > (shift.get(top) ?? 0) + 1e-6) { shift.set(top, wanted); moved = true; }
    }
  }
  let corners = 0;
  for (const part of parts) {
    const moves = new Map(), counted = new Set();            // by corner, so that what hangs together stays whole
    for (let t = 0; t < part.of.length; t++) {
      const way = part.of[t] < 0 ? 0 : shift.get(part.of[t]);
      if (!way) continue;
      for (let k = 0; k < 3; k++) {
        const corner = part.place[part.index[t * 3 + k]], once = corner + ':' + part.of[t];
        if (counted.has(once)) continue;
        counted.add(once);
        const sides = moves.get(corner) ?? moves.set(corner, []).get(corner), [x, y, z] = part.normals.subarray(t * 3, t * 3 + 3);
        const same = sides.find(side => side.x * x + side.y * y + side.z * z > .95);
        if (!same) sides.push({x, y, z, way}); else same.way = Math.max(same.way, way);
      }
    }
    if (!moves.size) continue;
    for (let i = 0; i < part.place.length; i++) {
      const sides = moves.get(part.place[i]);
      if (!sides) continue;
      for (const {x, y, z, way} of sides) { part.position[i * 3] += x * way; part.position[i * 3 + 1] += y * way; part.position[i * 3 + 2] += z * way; }
      corners++;
    }
    part.moved = true;
  }
  return {patches: shift.size, corners, area: [...shift.keys()].reduce((sum, key) => sum + areas.get(key), 0), relations, areas, shift, owner};
}

export function liftLayers(bytes) {
  const {gltf, bin} = readGlb(bytes), whole = [], sets = [], result = {patches: 0, corners: 0, area: 0};
  if (bin.byteOffset % 4) throw Error('The numbers of this file do not lie on whole words');
  const coloursOf = number => {
    if (number === undefined) return null;
    const {array, width, normalized, componentType} = readAccessor({gltf, bin}, number), most = normalized ? {5121: 255, 5123: 65535}[componentType] : 1;
    return Float32Array.from({length: array.length / width * 4}, (_, i) => i % 4 < width ? array[Math.floor(i / 4) * width + i % 4] / most : 1);
  };
  const partOf = primitive => {
    const accessor = gltf.accessors[primitive.attributes.POSITION], view = gltf.bufferViews[accessor.bufferView], number = gltf.accessors[primitive.indices], list = gltf.bufferViews[number.bufferView];
    if (accessor.componentType !== 5126 || (view.byteStride ?? 12) !== 12) throw Error('Positions are expected as they come from cull-map.mjs');
    const Kind = number.componentType === 5125 ? Uint32Array : Uint16Array, material = gltf.materials[primitive.material];
    return {accessor, name: material.name, both: Boolean(material.doubleSided), colours: coloursOf(primitive.attributes.COLOR_0),
      position: new Float32Array(bin.buffer, bin.byteOffset + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0), accessor.count * 3),
      index: new Kind(bin.buffer.slice(bin.byteOffset + (list.byteOffset ?? 0) + (number.byteOffset ?? 0), bin.byteOffset + (list.byteOffset ?? 0) + (number.byteOffset ?? 0) + number.count * Kind.BYTES_PER_ELEMENT))};
  };
  for (const node of gltf.nodes) {
    if (node.mesh === undefined) continue;
    if (node.matrix || node.translation || node.rotation || node.scale) throw Error('Pieces are expected where they stand');
    const parts = gltf.meshes[node.mesh].primitives.map(partOf);
    if (node.extensions?.EXT_mesh_gpu_instancing) sets.push(parts); else whole.push(...parts);
  }
  const details = [whole, ...sets].map(parts => {
    const done = lift(parts);
    for (const key of Object.keys(result)) result[key] += done[key];
    for (const {accessor, position, moved} of parts) if (moved) {
      accessor.min = [Infinity, Infinity, Infinity]; accessor.max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < position.length; i++) { accessor.min[i % 3] = Math.min(accessor.min[i % 3], position[i]); accessor.max[i % 3] = Math.max(accessor.max[i % 3], position[i]); }
    }
    return {parts, ...done};
  });
  return {bytes: writeGlb(gltf, [bin]), result, details};
}

if (process.argv[1]?.endsWith('lift-layers.mjs')) {
  const [from, to] = process.argv.slice(2), file = await readFile(from), {bytes, result} = liftLayers(new Uint8Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)));
  await writeFile(to, bytes);
  console.log(`${result.patches} patches of ${result.area.toFixed(0)} square metres lifted to ${apart * 1000} mm, ${result.corners} corners moved`);
}
