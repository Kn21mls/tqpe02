// The second half of cull-map.mjs: what is left of the school, sorted by rooms.
import {MeshoptSimplifier} from 'meshoptimizer';
import {Matrix4, Quaternion, Vector3} from 'three';
import {cellOf, inside, at, size} from './cull-grid.mjs';
import {readAccessor, writeGlb} from './raw-glb.mjs';

await MeshoptSimplifier.ready;

const enough = {inside: [400, 24], street: [800, 60]};      // triangles worth a piece of their own; metres to join over
const fine = .0025;                                        // metres nobody misses on a bend or a bevel
const container = /^(locker|cabinet_)/;                     // what opens and shows its inside

// Repeated furniture keeps one mesh and many places. The rest is written out:
// a piece of a room is cheaper than another draw call.
const repeats = (triangles, places) => places >= 8 && triangles * places >= 2500;

function usesPictures(material) {
  let found = false;
  const visit = node => {
    for (const [key, value] of Object.entries(node ?? {})) {
      if (key.endsWith('Texture') && Number.isInteger(value?.index)) {
        if (value.texCoord) throw Error('Second texture coordinates are not expected: ' + material.name);
        found = true;
      } else if (value && typeof value === 'object') visit(value);
    }
  };
  visit(material);
  return found;
}

// One paint under many names, like the zones of the school or the numbered copies
// of Blender, is one surface under the shortest of them. Names the game gives a
// picture of its own keep apart.
function sameSurface(materials, bound) {
  const first = new Map(), plain = materials.map(({name}) => name.replace(/ · \d+-\d+-\d+$/, '').replace(/\.\d{3}$/, ''));
  const keys = materials.map((material, i) => plain[i] + JSON.stringify({...material, name: ''}) + JSON.stringify(bound[material.name] ?? ''));
  keys.forEach((key, i) => { if (!first.has(key) || materials[i].name.length < materials[first.get(key)].name.length) first.set(key, i); });
  for (const i of first.values()) if (/ · \d+-\d+-\d+$/.test(materials[i].name)) materials[i].name = plain[i];
  return keys.map(key => first.get(key));
}

// Which room a point belongs to: the nearest air of a player.
function roomFinder({piece}) {
  const shells = [];
  for (let r = 0; r <= 10; r++) {
    const shell = [];
    for (let z = -r; z <= r; z++) for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) === r) shell.push([x, y, z, x * x + y * y + z * z]);
    shells.push(shell.sort((a, b) => a[3] - b[3]));
  }
  const known = new Map(), middles = new Map();
  piece.forEach((name, index) => {
    if (!name) return;
    const middle = middles.get(name) ?? middles.set(name, [0, 0, 0, 0]).get(name);
    middle[0] += index % size[0]; middle[1] += Math.floor(index / size[0]) % size[1]; middle[2] += Math.floor(index / size[0] / size[1]); middle[3]++;
  });
  for (const middle of middles.values()) for (let axis = 0; axis < 3; axis++) middle[axis] /= middle[3];
  return (x, y, z) => {
    const c = [cellOf(x, 0), cellOf(y, 1), cellOf(z, 2)], key = c.join();
    if (known.has(key)) return known.get(key);
    let found = 0;
    if (c.every((value, axis) => value > -12 && value < size[axis] + 12)) search: for (const shell of shells) for (const [dx, dy, dz] of shell)
      if (inside(c[0] + dx, c[1] + dy, c[2] + dz) && (found = piece[at(c[0] + dx, c[1] + dy, c[2] + dz)])) break search;
    if (!found) {                                           // out in the yard or the street
      let best = Infinity;
      for (const [name, middle] of middles) { const way = (middle[0] - c[0]) ** 2 + (middle[1] - c[1]) ** 2 * 4 + (middle[2] - c[2]) ** 2; if (way < best) { best = way; found = name; } }
    }
    known.set(key, found);
    return found;
  };
}

const storey = y => y < 3.3 ? 0 : y < 7.05 ? 1 : 2, open = 3;   // floors; the open air is one of its own
const street = (x, z) => 1000 + Math.max(0, Math.min(29, Math.floor(x / 24) + 10)) * 30 + Math.max(0, Math.min(29, Math.floor(z / 24) + 10));

// The connected pieces of a mesh, by the first corner that names them.
export function piecesOf({position, index}) {
  const known = new Map(), parent = [];
  const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const corner = Array.from(index, i => {
    const key = position[i * 3] + ',' + position[i * 3 + 1] + ',' + position[i * 3 + 2];
    if (!known.has(key)) { known.set(key, parent.length); parent.push(parent.length); }
    return known.get(key);
  });
  for (let i = 0; i < corner.length; i += 3) { parent[find(corner[i + 1])] = find(corner[i]); parent[find(corner[i + 2])] = find(corner[i]); }
  return Uint32Array.from({length: corner.length / 3}, (_, i) => find(corner[i * 3]));
}

// A strip a few millimetres wide can slip between the pixels of every picture.
// When the face it continues is in sight, it stays.
function mend({asked, seen, kinds}) {
  const edges = new Map(), narrow = [], normal = t => {
    const o = t * 9, ux = asked[o + 3] - asked[o], uy = asked[o + 4] - asked[o + 1], uz = asked[o + 5] - asked[o + 2], vx = asked[o + 6] - asked[o], vy = asked[o + 7] - asked[o + 1], vz = asked[o + 8] - asked[o + 2];
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  };
  const spot = o => Math.imul(Math.round(asked[o] * 2e3), 73856093) ^ Math.imul(Math.round(asked[o + 1] * 2e3), 19349663) ^ Math.imul(Math.round(asked[o + 2] * 2e3), 83492791);
  const edgesOf = t => { const a = spot(t * 9), b = spot(t * 9 + 3), c = spot(t * 9 + 6); return [[a, b], [b, c], [c, a]].map(([p, q]) => Math.min(p, q) * 4294967296 + (Math.max(p, q) >>> 0)); };
  for (let t = 0; t < seen.length; t++) {
    if (seen[t] || kinds[t] === 2) continue;
    const o = t * 9, area = Math.hypot(...normal(t)) / 2;
    const longest = Math.max(Math.hypot(asked[o] - asked[o + 3], asked[o + 1] - asked[o + 4], asked[o + 2] - asked[o + 5]), Math.hypot(asked[o + 3] - asked[o + 6], asked[o + 4] - asked[o + 7], asked[o + 5] - asked[o + 8]), Math.hypot(asked[o + 6] - asked[o], asked[o + 7] - asked[o + 1], asked[o + 8] - asked[o + 2]));
    if (area > .01 && 2 * area / longest > .008 || area < 1e-10) continue;
    narrow.push(t);
    for (const edge of edgesOf(t)) edges.set(edge, null);
  }
  for (let t = 0; t < seen.length; t++) if (seen[t] && kinds[t] !== 2) for (const edge of edgesOf(t)) if (edges.has(edge)) { const list = edges.get(edge); if (list) list.push(t); else edges.set(edge, [t]); }
  let mended = 0;
  for (let round = 0, found = true; round < 3 && found; round++) {
    found = false;
    for (const t of narrow) {
      if (seen[t]) continue;
      const own = normal(t), length = Math.hypot(...own), sides = edgesOf(t);
      const near = sides.flatMap(edge => edges.get(edge) ?? []).find(other => { const n = normal(other); return Math.abs(n[0] * own[0] + n[1] * own[1] + n[2] * own[2]) > .998 * length * Math.hypot(...n); });
      if (near === undefined) continue;
      seen[t] = seen[near];
      for (const edge of sides) { const list = edges.get(edge); if (list) list.push(t); else edges.set(edge, [t]); }
      mended++;
      found = true;
    }
  }
  return mended;
}

// Doors, lockers and props go or stay as whole pieces: seen from somewhere, or
// inside something seen that opens.
function sortThings(entries, asked, seen) {
  const things = [], grid = new Map();
  for (const entry of entries) if (entry.loose) {
    entry.names = piecesOf(entry);
    entry.things = entry.first.map(first => {
      const own = new Map();
      entry.names.forEach((name, i) => {
        const thing = own.get(name) ?? own.set(name, {low: [1e9, 1e9, 1e9], high: [-1e9, -1e9, -1e9], bits: 0, opens: container.test(entry.name)}).get(name), o = (first + i) * 9;
        for (let k = 0; k < 9; k++) { const axis = k % 3; thing.low[axis] = Math.min(thing.low[axis], asked[o + k]); thing.high[axis] = Math.max(thing.high[axis], asked[o + k]); }
        thing.bits |= seen[first + i];
      });
      for (const thing of own.values()) { thing.stays = thing.bits > 0; things.push(thing); }
      return own;
    });
  }
  const cells = function* ({low, high}, more = 0) { for (let x = Math.floor(low[0] - more); x <= high[0] + more; x++) for (let y = Math.floor(low[1] - more); y <= high[1] + more; y++) for (let z = Math.floor(low[2] - more); z <= high[2] + more; z++) yield x + ',' + y + ',' + z; };
  const put = thing => { for (const cell of cells(thing)) { if (!grid.has(cell)) grid.set(cell, []); grid.get(cell).push(thing); } };
  const around = (low, high, more) => { for (const cell of cells({low, high}, Math.max(0, more))) for (const other of grid.get(cell) ?? []) if (low.every((value, axis) => value - more <= other.high[axis] && high[axis] + more >= other.low[axis])) return other; };
  let fresh = things.filter(thing => thing.stays && thing.opens), inner = 0;
  for (let round = 0; round < 4 && fresh.length; round++) {
    fresh.forEach(put);
    fresh = [];
    for (const thing of things) {
      if (thing.stays) continue;
      const middle = thing.low.map((value, axis) => (value + thing.high[axis]) / 2), other = thing.opens ? around(thing.low, thing.high, .05) : around(middle, middle, .02);
      if (!other) continue;
      thing.stays = true;
      thing.bits = other.bits;
      inner++;
      if (thing.opens) fresh.push(thing);
    }
  }
  // What lies in a cupboard that opens must be there when it does.
  const inside = t => { const o = t * 9, middle = [0, 1, 2].map(axis => (asked[o + axis] + asked[o + axis + 3] + asked[o + axis + 6]) / 3); return around(middle, middle, -.004); };
  return {inside, inner, all: things.length, gone: things.filter(({stays}) => !stays).length};
}

// A handful of triangles is not worth a piece: it joins the nearest one of the
// same surface on the same floor.
function gather(groups) {
  const list = [...groups.values()], done = new Set();
  for (;;) {
    list.sort((a, b) => a.count - b.count);
    let joined = false;
    for (const small of list) {
      const [least, reach] = enough[small.floor === open ? 'street' : 'inside'];
      if (small.count >= least || done.has(small)) continue;
      let best = reach ** 2, near;
      for (const other of list) {
        if (other === small || other.floor !== small.floor) continue;
        const way = (small.x / small.count - other.x / other.count) ** 2 + (small.z / small.count - other.z / other.count) ** 2;
        if (way < best) { best = way; near = other; }
      }
      if (!near) { done.add(small); continue; }
      if (small.count > near.count) near.zone = small.zone;
      for (const value of small.faces) near.faces.push(value);
      for (const key of ['count', 'x', 'z']) near[key] += small[key];
      list.splice(list.indexOf(small), 1);
      joined = true;
      break;
    }
    if (!joined) return list;
  }
}

// Corners where two pieces meet: moving one of them would open a crack.
function meetings(pieces, entries, asked) {
  const mask = 2 ** 23 - 1, owner = new Int32Array(mask + 1), spots = new Int32Array((mask + 1) * 3);
  const find = (x, y, z) => {
    x = Math.round(x * 5e3); y = Math.round(y * 5e3); z = Math.round(z * 5e3);
    let slot = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask;
    while (owner[slot] && (spots[slot * 3] !== x || spots[slot * 3 + 1] !== y || spots[slot * 3 + 2] !== z)) slot = slot + 1 & mask;
    if (!owner[slot]) { spots[slot * 3] = x; spots[slot * 3 + 1] = y; spots[slot * 3 + 2] = z; }
    return slot;
  };
  pieces.forEach(({faces}, number) => {
    for (let f = 0; f < faces.length; f += 3) {
      const entry = entries[faces[f]], o = (entry.first[faces[f + 1]] + faces[f + 2]) * 9, name = entry.loose ? -1 : number + 1;
      for (let k = 0; k < 9; k += 3) { const slot = find(asked[o + k], asked[o + k + 1], asked[o + k + 2]); owner[slot] = owner[slot] && owner[slot] !== name ? -1 : name; }
    }
  });
  return (x, y, z) => owner[find(x, y, z)] === -1;
}

// Corners that change nothing go: long walls cut into strips, bends finer than
// anybody sees. Shading, pictures and the seams between pieces stay.
function simplify({positions, normals, uvs, colours}, from, to, met) {
  const known = new Map(), names = [], index = new Uint32Array(to - from), low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (let i = from; i < to; i++) {
    let key = '';
    for (let k = 0; k < 3; k++) {
      const value = positions[i * 3 + k];
      low[k] = Math.min(low[k], value);
      high[k] = Math.max(high[k], value);
      key += value + ',' + Math.round(normals[i * 3 + k] * 200) + ',';
    }
    if (uvs) key += Math.round(uvs[i * 2] * 4096) + ',' + Math.round(uvs[i * 2 + 1] * 4096);
    if (colours) key += ',' + colours[i * 4] + ',' + colours[i * 4 + 1] + ',' + colours[i * 4 + 2] + ',' + colours[i * 4 + 3];
    if (!known.has(key)) { known.set(key, names.length); names.push(i); }
    index[i - from] = known.get(key);
  }
  // A unit of an attribute is worth so many metres: twenty millimetres for a
  // whole turn of the light, a metre for a picture, fifty millimetres for a colour.
  const size = Math.max(...high.map((value, k) => value - low[k])), weights = [.02, .02, .02, ...uvs ? [1, 1] : [], ...colours ? [.05, .05, .05, .05] : []].map(metres => metres / size), width = weights.length;
  const corners = new Float32Array(names.length * 3), looks = new Float32Array(names.length * width);
  names.forEach((i, at) => {
    corners.set(positions.subarray(i * 3, i * 3 + 3), at * 3);
    looks.set(normals.subarray(i * 3, i * 3 + 3), at * width);
    if (uvs) looks.set(uvs.subarray(i * 2, i * 2 + 2), at * width + 3);
    if (colours) for (let k = 0; k < 4; k++) looks[at * width + width - 4 + k] = colours[i * 4 + k] / 65535;
  });
  const locks = Uint8Array.from(names, i => met(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]) ? 1 : 0);
  const [out] = MeshoptSimplifier.simplifyWithAttributes(index, corners, 3, looks, width, weights, locks, 3, fine, ['ErrorAbsolute']);
  return Array.from(out, at => names[at]);
}

export function writeSchool({file, gltf, matrices, entries, seen, kinds, asked, air}, bound = {}) {
  // A colour picture is no relief: two of the oldest materials name theirs twice, and it would be loaded twice.
  const pictureOf = slot => slot && (gltf.textures[slot.index].extensions?.EXT_texture_webp?.source ?? gltf.textures[slot.index].source);
  for (const material of gltf.materials) if (material.normalTexture && pictureOf(material.normalTexture) === pictureOf(material.pbrMetallicRoughness?.baseColorTexture)) delete material.normalTexture;
  const surface = sameSurface(gltf.materials, bound);
  for (const entry of entries) entry.material = surface[entry.primitive.material];
  const roomOf = roomFinder(air), surfaces = new Map(), kept = [], unseen = {fixed: 0, all: 0};
  const mended = mend({asked, seen, kinds}), things = sortThings(entries, asked, seen);
  const add = (material, zone, floor, x, z, face) => {
    if (!surfaces.has(material)) surfaces.set(material, new Map());
    const key = zone * 4 + floor, groups = surfaces.get(material);
    const group = groups.get(key) ?? groups.set(key, {zone, floor, count: 0, x: 0, z: 0, faces: []}).get(key);
    group.faces.push(...face);
    group.count++;
    group.x += x;
    group.z += z;
  };
  let hidden = 0;
  for (const entry of entries) if (!entry.loose) for (const first of entry.first) for (let t = first; t < first + entry.index.length / 3; t++) if (!seen[t]) { const other = things.inside(t); if (other) { seen[t] = other.bits; hidden++; } }
  const stays = (entry, place) => entry.loose ? [...entry.things[place].values()].some(thing => thing.stays) : seen.subarray(entry.first[place], entry.first[place] + entry.index.length / 3).some(Boolean);
  const meshes = new Map();                                 // how much of a repeated mesh there is in all its parts
  for (const entry of entries) {
    const mesh = entry.mesh, sum = meshes.get(mesh) ?? {triangles: 0, entries: []};
    sum.triangles += entry.index.length / 3;
    sum.entries.push(entry);
    meshes.set(mesh, sum);
  }
  for (const mesh of meshes.values()) {
    const [{places}] = mesh.entries;
    mesh.whole = mesh.entries.every(entry => entry.places.length === places.length);
    mesh.used = mesh.whole ? places.map((_, place) => place).filter(place => mesh.entries.some(entry => stays(entry, place))) : [];
  }
  entries.forEach((entry, number) => {
    const {index, places} = entry, triangles = index.length / 3, still = !entry.loose, mesh = meshes.get(entry.mesh);
    if (mesh.whole && repeats(mesh.triangles, mesh.used.length)) {
      const used = [];
      for (let i = 0; i < triangles; i++) if (!still || entry.first.some(first => seen[first + i])) used.push(i);
      unseen.all += triangles * places.length;
      unseen.fixed += triangles * places.length - used.length * mesh.used.length;
      if (used.length) kept.push({entry, number, used, at: mesh.used});
      return;
    }
    if (still) {
      entry.first.forEach((first, place) => {
        for (let i = 0; i < triangles; i++) {
          unseen.all++;
          const t = first + i, o = t * 9, bits = seen[t], side = bits & 3 || bits >> 2;
          if (!bits) { unseen.fixed++; continue; }
          const [ax, ay, az, bx, by, bz, cx, cy, cz] = asked.subarray(o, o + 9);
          const x = (ax + bx + cx) / 3, y = (ay + by + cy) / 3, z = (az + bz + cz) / 3;
          if (!(bits & 3)) { add(entry.material, street(x, z), open, x, z, [number, place, i]); continue; }
          let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay), ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az), nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
          const length = Math.hypot(nx, ny, nz) || 1, step = (side & 1 ? .2 : -.2) / length;
          add(entry.material, roomOf(x + nx * step, y + ny * step, z + nz * step), storey(y), x, z, [number, place, i]);
        }
      });
      return;
    }
    // Doors, lockers and props: a joined piece stays in one mesh, the game takes it apart by touch.
    entry.things.forEach((own, place) => {
      for (const thing of own.values()) {
        const [x, y, z] = thing.middle = thing.low.map((value, axis) => (value + thing.high[axis]) / 2);
        thing.zone = thing.bits & 3 ? roomOf(x, y, z) : street(x, z);
        thing.floor = thing.bits & 3 ? storey(y) : open;
      }
      for (let i = 0; i < triangles; i++) {
        unseen.all++;
        const {stays, zone, floor, middle: [x, , z]} = own.get(entry.names[i]);
        if (stays) add(entry.material, zone, floor, x, z, [number, place, i]);
        else unseen.fixed++;
      }
    });
  });

  // ---------- the file
  const out = {asset: {version: '2.0', generator: 'cull-map'}, scene: 0, scenes: [{nodes: []}], nodes: [], meshes: [], materials: [], textures: [],
    samplers: gltf.samplers, images: [], accessors: [], bufferViews: [], buffers: [{byteLength: 0}],
    extensionsUsed: gltf.extensionsUsed, extensionsRequired: gltf.extensionsRequired};
  const chunks = [];
  let bytes = 0;
  const store = array => {
    out.bufferViews.push({buffer: 0, byteOffset: bytes, byteLength: array.byteLength});
    chunks.push(array);
    bytes += Math.ceil(array.byteLength / 4) * 4;
    return out.bufferViews.length - 1;
  };
  const accessor = (array, type, componentType, count, extra = {}) => { out.accessors.push({bufferView: store(array), componentType, count, type, ...extra}); return out.accessors.length - 1; };
  const pictured = gltf.materials.map(usesPictures), coloured = new Set(entries.filter(({primitive}) => primitive.attributes.COLOR_0 !== undefined).map(({material}) => material));
  const loaded = new Map();
  const attribute = (entry, name) => {
    const index = entry.primitive.attributes[name], key = entry.primitive;
    if (index === undefined) return null;
    if (!loaded.has(key)) loaded.set(key, {});
    return loaded.get(key)[name] ??= readAccessor(file, index);
  };
  const colour = ({array, componentType}, i) => componentType === 5126 ? Math.min(1, Math.max(0, array[i])) * 65535 : componentType === 5121 ? array[i] * 257 : array[i];
  // Pictures come along with the first surface that shows them.
  const textures = new Map(), images = new Map();
  const picture = index => {
    if (!textures.has(index)) {
      const texture = structuredClone(gltf.textures[index]);
      for (const holder of [texture, ...Object.values(texture.extensions ?? {})]) if (holder.source !== undefined) {
        if (!images.has(holder.source)) {
          const {bufferView, ...image} = gltf.images[holder.source], {byteOffset = 0, byteLength} = gltf.bufferViews[bufferView];
          images.set(holder.source, out.images.push({...image, bufferView: store(file.bin.slice(byteOffset, byteOffset + byteLength))}) - 1);
        }
        holder.source = images.get(holder.source);
      }
      textures.set(index, out.textures.push(texture) - 1);
    }
    return textures.get(index);
  };
  const withPictures = node => Object.fromEntries(Object.entries(node).map(([key, value]) => [key,
    key.endsWith('Texture') && Number.isInteger(value?.index) ? {...value, index: picture(value.index)} : value && typeof value === 'object' && !Array.isArray(value) ? withPictures(value) : value]));
  const slots = new Map();                                 // materials in use, in the order they are met
  const slot = material => {
    if (material === undefined) return undefined;
    if (!slots.has(material)) { slots.set(material, slots.size); out.materials.push(withPictures(gltf.materials[material])); }
    return slots.get(material);
  };
  const pieces = [...surfaces].sort((a, b) => a[0] - b[0]).flatMap(([material, groups]) => gather(groups).map(group => ({...group, material}))), met = meetings(pieces, entries, asked);
  // One primitive from a list of (piece, place, triangle); `world`: written where it stands.
  function primitive(material, faces, world) {
    const pictures = pictured[material], paints = coloured.has(material), order = [];
    let count = faces.length, still = 0;
    for (const loose of [false, true]) for (let f = 0; f < faces.length; f += 3) if (entries[faces[f]].loose === loose) { order.push(faces[f], faces[f + 1], faces[f + 2]); still += !loose; }
    faces = order;
    let positions = new Float32Array(count * 3), normals = new Float32Array(count * 3), uvs = pictures && new Float32Array(count * 2), colours = paints && new Uint16Array(count * 4).fill(65535);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    let o = 0;
    for (let f = 0; f < faces.length; f += 3) {
      const entry = entries[faces[f]], m = world && matrices[entry.places[faces[f + 1]]], flipped = m && m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]) < 0;
      const normal = attribute(entry, 'NORMAL'), uv = pictures && attribute(entry, 'TEXCOORD_0'), paint = paints && attribute(entry, 'COLOR_0');
      for (let k = 0; k < 3; k++, o++) {
        const v = entry.index[faces[f + 2] * 3 + (flipped ? 2 - k : k)], [x, y, z] = entry.position.subarray(v * 3, v * 3 + 3), [a, b, c] = normal ? normal.array.subarray(v * 3, v * 3 + 3) : [0, 1, 0];
        const p = m ? [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]] : [x, y, z];
        // Normals turn with the cofactors of the matrix: right for any scale.
        const n = m ? [(m[5] * m[10] - m[6] * m[9]) * a + (m[6] * m[8] - m[4] * m[10]) * b + (m[4] * m[9] - m[5] * m[8]) * c,
          (m[2] * m[9] - m[1] * m[10]) * a + (m[0] * m[10] - m[2] * m[8]) * b + (m[1] * m[8] - m[0] * m[9]) * c,
          (m[1] * m[6] - m[2] * m[5]) * a + (m[2] * m[4] - m[0] * m[6]) * b + (m[0] * m[5] - m[1] * m[4]) * c] : [a, b, c];
        const length = (Math.hypot(...n) || 1) * (flipped ? -1 : 1);
        for (let axis = 0; axis < 3; axis++) {
          positions[o * 3 + axis] = p[axis];
          normals[o * 3 + axis] = n[axis] / length;
          min[axis] = Math.min(min[axis], positions[o * 3 + axis]);
          max[axis] = Math.max(max[axis], positions[o * 3 + axis]);
        }
        if (uv) { uvs[o * 2] = uv.array[v * 2]; uvs[o * 2 + 1] = uv.array[v * 2 + 1]; }
        if (paint) for (let c = 0; c < paint.width; c++) colours[o * 4 + c] = colour(paint, v * paint.width + c);
      }
    }
    const looks = {positions, normals, uvs, colours};
    const left = world && still ? [...simplify(looks, 0, still * 3, met), ...Array.from({length: count - still * 3}, (_, i) => still * 3 + i)] : null;
    if (left && left.length < count) {
      stats.simplified += (count - left.length) / 3;
      const take = (array, width) => { const out = new array.constructor(left.length * width); left.forEach((i, at) => out.set(array.subarray(i * width, i * width + width), at * width)); return out; };
      positions = take(positions, 3);
      normals = take(normals, 3);
      if (uvs) uvs = take(uvs, 2);
      if (colours) colours = take(colours, 4);
      count = left.length;
    }
    const attributes = {POSITION: accessor(positions, 'VEC3', 5126, count, {min, max}), NORMAL: accessor(normals, 'VEC3', 5126, count)};
    if (pictures) attributes.TEXCOORD_0 = accessor(uvs, 'VEC2', 5126, count);
    if (paints) attributes.COLOR_0 = accessor(colours, 'VEC4', 5123, count, {normalized: true});
    return {attributes, indices: accessor(Uint32Array.from({length: count}, (_, i) => i), 'SCALAR', 5125, count), material: slot(material), mode: 4};
  }
  const rooms = new Map(), stats = {pieces: 0, triangles: 0, simplified: 0, repeated: 0, street: 0, mended, things: {all: things.all, gone: things.gone, inner: things.inner, hidden}};
  for (const {material, zone, floor, faces, count} of pieces) {
    if (!rooms.has(zone)) rooms.set(zone, []);
    rooms.get(zone).push(primitive(material, faces, true));
    stats.pieces++;
    stats.triangles += count;
    if (floor === open) stats.street += count;
  }
  stats.triangles -= stats.simplified;
  const node = value => { out.scenes[0].nodes.push(out.nodes.length); out.nodes.push(value); };
  for (const [zone, primitives] of [...rooms].sort((a, b) => a[0] - b[0])) {
    out.meshes.push({primitives});
    node({name: 'room-' + zone, mesh: out.meshes.length - 1});     // a name keeps gltfpack from joining rooms
  }
  const repeated = new Map();
  for (const {entry, number, used, at} of kept) {
    const own = repeated.get(entry.mesh) ?? repeated.set(entry.mesh, {primitives: [], entry, at}).get(entry.mesh);
    own.primitives.push(primitive(entry.material, used.flatMap(i => [number, 0, i]), false));
    stats.repeated += used.length * at.length;
    stats.pieces++;
  }
  // Repeated furniture: one mesh, and a list of places for every room it stands in.
  const turn = new Matrix4(), check = new Matrix4(), move = new Vector3(), spin = new Quaternion(), grow = new Vector3();
  let groups = 0;
  for (const {primitives, entry, at: used} of repeated.values()) {
    const mesh = out.meshes.push({primitives}) - 1, {min, max} = out.accessors[primitives[0].attributes.POSITION], seats = new Map();
    for (const place of used) {
      turn.fromArray(matrices[entry.places[place]]).decompose(move, spin, grow);
      if (check.compose(move, spin, grow).elements.some((value, i) => Math.abs(value - turn.elements[i]) > 1e-4) || turn.determinant() < 0) throw Error('A repeated piece is mirrored or skewed: ' + entry.name);
      const room = roomOf(...new Vector3().addVectors(new Vector3(...min), new Vector3(...max)).multiplyScalar(.5).applyMatrix4(turn).toArray());
      const seat = seats.get(room) ?? seats.set(room, [[], [], []]).get(room);
      [move, spin, grow].forEach((value, i) => seat[i].push(...value.toArray()));
    }
    for (const [moves, spins, sizes] of seats.values()) {
      const count = moves.length / 3, floats = (values, type) => accessor(new Float32Array(values), type, 5126, count);
      node({mesh, extensions: {EXT_mesh_gpu_instancing: {attributes: {TRANSLATION: floats(moves, 'VEC3'), ROTATION: floats(spins, 'VEC4'), SCALE: floats(sizes, 'VEC3')}}}});
      groups++;
    }
  }
  if (groups) out.extensionsUsed = [...new Set([...out.extensionsUsed ?? [], 'EXT_mesh_gpu_instancing'])];
  out.buffers[0].byteLength = bytes;
  for (const key of ['extensionsUsed', 'extensionsRequired', 'images', 'textures']) if (!out[key]?.length) delete out[key];
  return {bytes: writeGlb(out, chunks), stats: {...stats, groups, rooms: rooms.size, materials: surfaces.size, unseen: unseen.fixed, all: unseen.all}};
}
