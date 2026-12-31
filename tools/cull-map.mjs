// Takes out of the exported school what no player can ever see, and sorts the
// rest by rooms, so that the game can leave whole rooms out of a frame.
//
//   node tools/cull-map.mjs build/raw.glb build/culled.glb build/cull.json [seconds]
//
// 1. Where can an eye be? A flood fill of the air from the starting points, with
//    doors open, furniture ignored and a head's distance to everything solid.
//    Free flight obeys the same walls, so its heights are included, and once a
//    door leads outside, so is the open air around the school.
// 2. What can it see from there? cull-look.mjs asks the graphics card for as many
//    seconds as told. Every run adds to what the runs before it have seen.
//    Backs of cupboards, undersides of skirting, walls inside walls: gone.
// 3. The air is divided into rooms with the doors shut, long halls into pieces.
//    A triangle belongs to the room it is seen from. Rooms stay apart as nodes of
//    their own; build-v108-map.mjs takes the names off when the file is packed.
// Doors, lockers and loose furniture open and move: each stays whole or goes whole.
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {deserialize, serialize} from 'node:v8';
import {Box3, DoubleSide, Group, Mesh, Ray, Vector3} from 'three';
import {installDoors} from '../doors.js';
import {isInsert} from '../room-door-fit.js';
import {loadMapScene} from './check_map_geometry.js';
import {cell, cells, cellOf, dice, head, low, placeOf, rooms as grid, size, treeOf, yard} from './cull-grid.mjs';
import {choosePlaces, look} from './cull-look.mjs';
import {piecesOf, writeSchool} from './cull-write.mjs';
import {readAccessor, readGlb, worldMatrices} from './raw-glb.mjs';

// What the player opens, pushes or takes. It hides nothing for good and may be seen from any side.
export const loose = /^(door_|kz_door|stainless$|f3_brass_handle$|f3 • f3_door_poster|paper_notice$|V54 • Печать на памятках|locker|cabinet_oak|cabinet_|chair_beech|desk_laminate|wood_desk|table_white|f3_book_|bag_|leather_|sofa_yellow|f3_cabinet_blue|cooler_white|f3_cooler_bottle|laptop_|steel_black|steel_legs$|steel$|folding_leg$|f3_frame_black|aluminium)/;

const say = (() => { const start = Date.now(); return text => console.log(((Date.now() - start) / 1000).toFixed(0).padStart(4) + ' s  ' + text); })();
const {steps, cellAt, onEdge} = grid;

// A box of the grid is far from everything when the nearest surface is.
export function clearance(tree, place = placeOf) {
  const point = new Vector3(), hit = {};
  return (index, reach) => !(tree.closestPointToPoint(point.fromArray(place(index)), hit, reach * .5, reach)?.distance < reach);
}
const ray = new Ray(), from = new Vector3(), to = new Vector3();
function blocked(trees, a, b) {
  from.fromArray(a); to.fromArray(b).sub(from);
  const length = to.length();
  ray.origin.copy(from); ray.direction.copy(to).divideScalar(length || 1);
  return trees.some(tree => tree.raycastFirst(ray, DoubleSide, 0, length));
}

// The doors as the game will find them. Its map has every piece written where it
// stands; here pieces are still turned and stretched by their nodes.
export async function schoolDoors(source, shut = []) {
  const loaded = await loadMapScene(Buffer.from(source.buffer, source.byteOffset, source.byteLength)), scene = new Group();
  loaded.updateMatrixWorld(true);
  loaded.traverse(mesh => {
    if (!mesh.isMesh || !/^(door_|kz_door|stainless$|f3_brass_handle$|f3 • f3_door_poster|paper_notice$|V54 • Печать|glass$|V104 • (Дуб|Свет))/.test(mesh.material.name)) return;
    const flat = new Mesh(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld), mesh.material);
    scene.add(flat);
  });
  return {scene, doors: installDoors(scene, {extended: true, room305: true, shut})};
}

// The leaves a player can open, in the closed pose, from the code of the game.
export async function openLeaves(source, shut = []) {
  const {scene, doors} = await schoolDoors(source, shut), hinges = [...new Set(doors.values())];
  scene.updateMatrixWorld(true);
  return hinges.map(hinge => {
    const leaf = hinge.userData.leafBounds, middle = leaf.getCenter(new Vector3()).applyMatrix4(hinge.matrixWorld);
    const across = new Vector3(0, 0, 1).transformDirection(hinge.matrixWorld), along = new Vector3(1, 0, 0).transformDirection(hinge.matrixWorld);
    return {box: leaf.clone().expandByVector(new Vector3(.03, .03, .12)), width: leaf.max.x - leaf.min.x, middle, across, along, inverse: hinge.matrixWorld.clone().invert()};
  });
}

// A leaf with a wall right behind it is only a picture of a door, and one over a
// drop is worse. Neither may open: the game gets a list of them.
export function drawnLeaves(leaves, trees) {
  const far = (from, way, reach) => {
    ray.origin.copy(from); ray.direction.copy(way);
    return Math.min(reach, ...trees.map(tree => tree.raycastFirst(ray, DoubleSide, 0, reach)?.distance ?? reach));
  };
  const down = new Vector3(0, -1, 0);
  return leaves.filter(({middle, across, along, width, box}) => [1, -1].some(sign => {
    const way = across.clone().multiplyScalar(sign), half = (box.max.y - box.min.y) / 2;
    const at = (sideways, up, deep) => middle.clone().addScaledVector(along, sideways * width).addScaledVector(way, deep).setY(middle.y + up);
    const depths = [-.6, -.2, .2, .6].flatMap(up => [-.3, 0, .3].map(sideways => far(at(sideways, up, .06), way, 2) + .06)).sort((a, b) => a - b), deep = depths[6];
    return deep < .4 || far(at(0, 0, Math.min(.45, deep / 2)), down, 9) > half + 1.2;
  }));
}

// The open air, by the metre: a flood from the sky down to the porches.
export function openAir(trees) {
  const {cells: count, steps: ways, placeOf: place} = yard, state = new Uint8Array(count), near = new Uint8Array(count);   // 1 air, 2 not
  const point = new Vector3(), hit = {};
  const free = index => {
    if (state[index]) return state[index] === 1;
    let distance = 1;
    for (const tree of trees) { const found = tree.closestPointToPoint(point.fromArray(place(index)), hit, 0, distance)?.distance; if (found < distance) distance = found; }
    if (distance < 1) near[index] = 1;
    return (state[index] = distance >= .45 ? 1 : 2) === 1;
  };
  const start = yard.at(yard.size[0] >> 1, yard.size[1] - 2, yard.size[2] >> 1), queue = [start], open = new Uint8Array(count);
  free(start); open[start] = 1;
  for (const index of queue) {
    if (yard.onEdge(index)) continue;
    for (const step of ways) {
      const next = index + step;
      if (open[next] || !free(next) || (near[index] || near[next]) && blocked(trees, place(index), place(next))) continue;
      open[next] = 1;
      queue.push(next);
    }
  }
  return {open, queue: Uint32Array.from(queue)};
}

// The air behind every shut door is a room. Start where players start and open
// one door after another. Leaves nobody gets to, or with no room behind, stay
// shut in the game too, so the caller gets a list of them.
export function explore(solid, movable, starts, leaves, sky) {
  const rooms = new Int32Array(cells), eyes = new Uint8Array(cells), state = new Uint8Array(cells);   // 0 unknown, 1 air, 2 wall, 3 a leaf
  const clear = solid.map(tree => clearance(tree)), away = clearance(movable), sizes = [0], street = -1, all = [...solid, movable];
  const free = index => (state[index] ||= clear.every(test => test(index, head)) ? away(index, .15) ? 1 : 3 : 2) === 1;
  // Is this the open air? Some metre of it must be in plain sight and close.
  const outdoors = place => {
    const c = place.map((value, axis) => yard.cellOf(value, axis));
    for (let r = 0; r < 2; r++) for (let dz = -r; dz <= r; dz++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== r || !yard.inside(c[0] + dx, c[1] + dy, c[2] + dz)) continue;
      const index = yard.at(c[0] + dx, c[1] + dy, c[2] + dz);
      if (sky.open[index] && !blocked(all, place, yard.placeOf(index))) return true;
    }
    return false;
  };
  const fill = start => {
    if (outdoors(placeOf(start))) return street;
    const name = sizes.length, wave = [start];
    rooms[start] = name;
    for (let i = 0; i < wave.length; i++) {
      const index = wave[i];
      if (onEdge(index) || !(i % 512) && i && outdoors(placeOf(index))) {   // a room without a wall is the street as well
        for (const other of wave) rooms[other] = 0;
        return street;
      }
      for (const step of steps) { const next = index + step; if (!rooms[next] && free(next)) { rooms[next] = name; wave.push(next); } }
    }
    sizes.push(wave);
    return name;
  };
  const roomAt = index => rooms[index] || (free(index) ? fill(index) : 0);
  const known = new Set();
  for (const start of starts) {
    const room = roomAt(cellAt(start));
    if (room === street) throw Error('A starting point lies in the open air: ' + start);
    if (room) known.add(room);
  }
  // Both sides of a leaf: the first free air in plain sight of it. Cupboards may
  // stand right in front, so look past them from several places of the leaf.
  const side = ({middle, across, along, width}, sign) => {
    const spot = (sideways, up, deep) => middle.clone().addScaledVector(along, sideways * width).addScaledVector(across, deep * sign).setY(middle.y + up).toArray();
    for (const deep of [.4, .55, .7, .9, 1.15, 1.4]) for (const up of [.2, -.2, .5, -.6]) for (const sideways of [0, .2, -.2, .35, -.35]) {
      const index = cellAt(spot(sideways, up, deep));
      if (!free(index) || blocked(solid, spot(sideways, up, .1), placeOf(index))) continue;
      return roomAt(index);
    }
    return 0;
  };
  const blind = [];
  let waiting = leaves.map(leaf => ({leaf, sides: [side(leaf, 1), side(leaf, -1)]}));
  const ways = waiting.slice();
  for (let moved = true; moved;) {
    moved = false;
    for (const door of waiting.slice()) {
      const [here, there] = known.has(door.sides[0]) ? door.sides : door.sides.slice().reverse();
      if (!known.has(here)) continue;
      waiting = waiting.filter(other => other !== door);
      moved = true;
      if (there) known.add(there);
      else blind.push(door.leaf);
    }
  }
  const outside = known.delete(street), queue = [...known].flatMap(room => sizes[room]);
  for (const index of queue) eyes[index] = 1;
  return {rooms, eyes, state, sizes: sizes.map(list => list.length ?? 0), known, queue, outside, blind, unreached: waiting.map(({leaf}) => leaf),
    exits: ways.filter(({sides}) => sides.includes(street) && sides.some(room => known.has(room))).map(({leaf}) => leaf)};
}

// The rest of the air: around the open leaves, and close to the walls.
function widen({rooms, eyes, state, queue}, solid) {
  const clear = solid.map(tree => clearance(tree));
  for (let wave = queue.slice(); wave.length;) {           // air around a leaf goes to the nearest room
    const next = [];
    for (const index of wave) for (const step of steps) if (state[index + step] === 3 && !eyes[index + step]) {
      rooms[index + step] = rooms[index];
      eyes[index + step] = 1;
      next.push(index + step);
    }
    queue.push(...next);
    wave = next;
  }
  const near = new Uint8Array(cells), open = queue.length;
  for (let i = 0; i < open; i++) for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const index = queue[i], next = index + dx + size[0] * (dy + size[1] * dz);
    if (eyes[next] || near[next] === 2) continue;
    if (!near[next]) near[next] = clear.every(test => test(next, .04)) ? 1 : 2;
    if (near[next] === 2 || blocked(solid, placeOf(index), placeOf(next))) continue;
    eyes[next] = 1;
    rooms[next] = rooms[index];
    queue.push(next);
  }
  return open;
}

// Halls and corridors are cut into pieces; small rooms stay whole.
function divide({rooms, sizes, queue}) {
  const names = new Map(), piece = new Int32Array(cells), boxes = sizes.map(() => [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]);
  const parts = index => [index % size[0], Math.floor(index / size[0]) % size[1], Math.floor(index / size[0] / size[1])];
  for (const index of queue) {
    const box = boxes[rooms[index]];
    parts(index).forEach((value, axis) => { box[axis] = Math.min(box[axis], value); box[axis + 3] = Math.max(box[axis + 3], value); });
  }
  const storey = y => { const height = (y + .5) * cell + low[1]; return height < 3.3 ? 0 : height < 7.05 ? 1 : 2; };
  for (const index of queue) {
    const name = rooms[index], box = boxes[name], [x, y, z] = parts(index);
    const cut = (value, axis) => {                         // pieces of 9 to 14 metres, never a sliver at the end
      const length = (box[axis + 3] - box[axis] + 1) * cell, count = Math.max(1, Math.round(length / 11));
      return Math.min(count - 1, Math.floor((value - box[axis]) * cell / length * count));
    };
    const small = sizes[name] * cell ** 3 < 12;            // niches and the insides of cupboards join by place alone
    const key = small ? ['0', Math.floor(x * cell / 11), storey(y), Math.floor(z * cell / 11)].join() : [name, cut(x, 0), storey(y), cut(z, 2)].join();
    if (!names.has(key)) names.set(key, names.size + 1);
    piece[index] = names.get(key);
  }
  return {piece, pieces: names.size};
}

export function readSchool(source) {
  const file = readGlb(source), {gltf} = file, matrices = worldMatrices(gltf);
  onePaint(file);
  // Every primitive once, every place it stands in.
  const meshes = gltf.meshes.map((mesh, number) => mesh.primitives.map(primitive => ({mesh: number, primitive, places: []})));
  gltf.nodes.forEach((node, index) => { if (node.mesh !== undefined && matrices[index]) for (const entry of meshes[node.mesh]) entry.places.push(index); });
  const entries = meshes.flat().filter(({places}) => places.length);
  for (const entry of entries) {
    const {primitive} = entry, material = gltf.materials[primitive.material] ?? {name: ''};
    entry.name = material.name;
    entry.position = readAccessor(file, primitive.attributes.POSITION).array;
    entry.index = primitive.indices === undefined ? Uint32Array.from({length: entry.position.length / 3}, (_, i) => i) : Uint32Array.from(readAccessor(file, primitive.indices).array);
    entry.loose = loose.test(entry.name);
    entry.door = /^(door_1|kz_door|door_oak|door_glass)/.test(entry.name);
    entry.clear = (material.alphaMode ?? 'OPAQUE') !== 'OPAQUE' || Boolean(material.extensions?.KHR_materials_transmission);
    entry.both = Boolean(material.doubleSided);
  }
  say(`${entries.length} pieces, ${entries.reduce((sum, entry) => sum + entry.index.length / 3, 0)} triangles, ${entries.reduce((sum, entry) => sum + entry.index.length / 3 * entry.places.length, 0)} drawn`);
  // The corners of all triangles where they stand; `number` gives every entry the numbers of its own.
  const soup = (list, {number = false, more = []} = {}) => {
    const out = new Float32Array(Math.max(1, list.reduce((sum, entry) => sum + entry.index.length * entry.places.length, 0) + more.length / 3) * 3);
    let o = 0;
    for (const entry of list) {
      if (number) entry.first = [];
      for (const place of entry.places) {
        const m = matrices[place], {position, index} = entry;
        if (number) entry.first.push(o / 9);
        for (const i of index) {
          const x = position[i * 3], y = position[i * 3 + 1], z = position[i * 3 + 2];
          out[o++] = m[0] * x + m[4] * y + m[8] * z + m[12];
          out[o++] = m[1] * x + m[5] * y + m[9] * z + m[13];
          out[o++] = m[2] * x + m[6] * y + m[10] * z + m[14];
        }
      }
    }
    out.set(more, o);
    return out;
  };
  return {file, gltf, matrices, entries, soup};
}

// A mesh whose materials ask for two different paints gets two sets of colours,
// and Blender leaves the first of them blank. The game reads only the first.
function onePaint(file) {
  const {gltf} = file, one = {5121: 255, 5123: 65535, 5126: 1};
  const blank = index => { const {array, width, componentType} = readAccessor(file, index); for (let i = 0; i < array.length; i++) if (i % width < 3 && array[i] < one[componentType] * .999) return false; return true; };
  for (const {primitives} of gltf.meshes) for (const {attributes} of primitives) {
    if (attributes.COLOR_1 === undefined) continue;
    if (blank(attributes.COLOR_0)) attributes.COLOR_0 = attributes.COLOR_1;
    delete attributes.COLOR_1;
  }
}

// The glass of a leaf moves with it, although windows wear the same glass.
function splitPanes(entries, matrices, leaves) {
  const point = new Vector3(), corner = new Vector3();
  return entries.flatMap(entry => {
    if (entry.loose || !isInsert(entry.name)) return [entry];
    const {position, index, places} = entry, names = piecesOf(entry);
    return places.flatMap(place => {
      const matrix = {elements: matrices[place]}, boxes = new Map();
      index.forEach((i, at) => {
        const name = names[Math.floor(at / 3)];
        if (!boxes.has(name)) boxes.set(name, new Box3());
        boxes.get(name).expandByPoint(corner.fromArray(position, i * 3).applyMatrix4(matrix));
      });
      const moves = new Map([...boxes].map(([name, box]) => [name, leaves.some(({box: leaf, inverse}) => leaf.containsPoint(box.getCenter(point).applyMatrix4(inverse)))]));
      const part = wanted => index.filter((_, at) => moves.get(names[Math.floor(at / 3)]) === wanted);
      return [{...entry, places: [place], index: part(false)}, {...entry, places: [place], index: part(true), loose: true, door: true}].filter(({index: own}) => own.length);
    });
  });
}

// Door pieces: a leaf that opens, or something that never moves, like a frame.
export function sortDoors(entries, matrices, leaves) {
  const moving = [], still = [], point = new Vector3();
  for (const entry of entries.filter(({door}) => door)) {
    const {position, index} = entry, names = piecesOf(entry);
    for (const place of entry.places) {
      const matrix = {elements: matrices[place]}, world = Array.from(index, i => new Vector3().fromArray(position, i * 3).applyMatrix4(matrix)), boxes = new Map();
      world.forEach((v, i) => { const name = names[Math.floor(i / 3)]; if (!boxes.has(name)) boxes.set(name, new Box3()); boxes.get(name).expandByPoint(v); });
      const opens = new Map([...boxes].map(([name, box]) => [name, leaves.some(({box: leaf, inverse}) => leaf.containsPoint(box.getCenter(point).applyMatrix4(inverse)))]));
      for (let i = 0; i < world.length; i += 3) (opens.get(names[i / 3]) ? moving : still).push(world[i], world[i + 1], world[i + 2]);
    }
  }
  const flat = list => { const out = new Float32Array(Math.max(3, list.length) * 3); list.forEach((v, i) => v.toArray(out, i * 3)); return out; };
  return {moving: flat(moving), still: flat(still)};
}

// The air of the school; a minute of work, so the answer is kept next to the file.
export async function airOf(source, starts, cache) {
  const school = readSchool(source), {matrices, soup} = school, leaves = await openLeaves(source);
  const entries = school.entries = splitPanes(school.entries, matrices, leaves), fixed = entries.filter(entry => !entry.loose);
  const key = createHash('sha256').update(source).update(await readFile(new URL(import.meta.url))).update(await readFile(new URL('./cull-grid.mjs', import.meta.url))).update(JSON.stringify(starts)).digest('hex');
  const kept = cache && await readFile(cache).then(deserialize).catch(() => null);
  if (kept?.key === key) {
    say(kept.text);
    return {...school, fixed, leaves, air: kept.air};
  }
  const solid = treeOf(soup(fixed)), drawn = drawnLeaves(leaves, [solid, treeOf(sortDoors(entries, matrices, leaves).still)]);
  let open = leaves.filter(leaf => !drawn.includes(leaf)), doors = sortDoors(entries, matrices, open);
  const sky = openAir([solid, treeOf(doors.still), treeOf(doors.moving)]);
  say(`${open.length} of ${leaves.length} leaves can open; ${sky.queue.length} metres of open air`);
  let air = explore([solid, treeOf(doors.still)], treeOf(doors.moving), starts, open, sky);
  const {blind, unreached} = air, closed = [...blind, ...unreached];
  if (closed.length) {                                     // now as part of the walls
    open = open.filter(leaf => !closed.includes(leaf));
    doors = sortDoors(entries, matrices, open);
    air = explore([solid, treeOf(doors.still)], treeOf(doors.moving), starts, open, sky);
  }
  const inner = widen(air, [solid, treeOf(doors.still)]), {piece, pieces} = divide(air), spot = ({middle}) => middle.toArray().map(value => +value.toFixed(2));
  const height = new Uint8Array(air.queue.length);         // how many cells of air there are below
  air.queue.forEach((index, i) => { let below = 0; while (below < 40 && air.eyes[index - size[0] * (below + 1)]) below++; height[i] = below; });
  const text = `air: ${(inner * cell ** 3).toFixed(0)} cubic metres in ${air.known.size} rooms, ${pieces} pieces; ${air.exits.length} leaves lead outside; shut: ${drawn.length} drawn on a wall, ${blind.length} with nothing behind, ${unreached.length} never reached`;
  say(text);
  const result = {eyes: air.eyes, piece, open: inner, height, queue: Uint32Array.from(air.queue), outside: air.outside, sky, rooms: air.rooms, known: [...air.known],
    exits: air.exits.map(spot), shut: [...drawn, ...closed].map(spot), drawn: drawn.map(spot), blind: blind.map(spot), unreached: unreached.map(spot)};
  if (cache) await writeFile(cache, serialize({key, text, air: result}));
  return {...school, fixed, leaves, air: result};
}

// Places for the graphics card to look from. Most of the time the eye is where a walker has it.
export function* eyesOf({queue, height, open, outside, sky}) {
  const random = dice(7), eye = {x: 0, y: 0, z: 0, out: false, weight: 1}, spread = reach => (random() - .5) * 2 * reach;
  for (let i = 0; i < queue.length; i++) {
    const [x, y, z] = placeOf(queue[i]), above = height[i] * cell + head, close = i >= open;
    eye.weight = (above > .8 && above < 1.8 ? 5 : 1) * (close ? .5 : 1);
    eye.x = x + (close ? 0 : spread(.11)); eye.y = y + (close ? 0 : spread(.11)); eye.z = z + (close ? 0 : spread(.11));
    yield eye;
  }
  if (!outside) return;
  eye.out = true;
  for (const index of sky.queue) {
    const [x, y, z] = yard.placeOf(index), away = Math.max(0, -x, x - 141, -5 - z, z - 97);
    if (random() * 12 < away - 12) continue;               // fewer places far from the school
    eye.weight = sky.open[index - yard.size[0]] && sky.open[index - 2 * yard.size[0]] ? 1 : 6;   // a walker's head is a metre or two up
    eye.x = x + spread(.4); eye.y = y + spread(.4); eye.z = z + spread(.4);
    yield eye;
  }
}

export async function cullMap(source, {starts, cache, seconds = 0, seed = 1} = {}) {
  const school = await airOf(source, starts, cache && cache + '.air'), {entries, soup, air} = school;
  const asked = soup(entries, {number: true}), kinds = new Uint8Array(asked.length / 9);
  for (const entry of entries) for (const first of entry.first) kinds.fill(entry.loose ? 2 : entry.clear ? 3 : entry.both ? 0 : 1, first, first + entry.index.length / 3);
  const places = seconds > 0 ? choosePlaces(eyesOf(air), {seed}) : {};
  if (seconds > 0) say(`${places.tiles.length} places to look from`);
  const seen = await look({asked, kinds, ...places}, {seconds, seed, cache: cache && cache + '.seen', say});
  // Beyond the yard nobody looked closely: what stands there stays.
  const [x0, , z0] = yard.low, x1 = x0 + yard.size[0], z1 = z0 + yard.size[2];
  let far = 0;
  if (air.outside) for (let t = 0; t < seen.length; t++) {
    if (seen[t]) continue;
    const o = t * 9, x = (asked[o] + asked[o + 3] + asked[o + 6]) / 3, z = (asked[o + 2] + asked[o + 5] + asked[o + 8]) / 3;
    if (x < x0 || x > x1 || z < z0 || z > z1) { seen[t] = 12; far++; }
  }
  if (far) say(`${far} triangles beyond the yard stay unseen but whole`);
  return {...school, asked, kinds, seen};
}

export async function startingPoints() {
  const {spawns} = JSON.parse(await readFile(new URL('../dist/room-305/school-map.json', import.meta.url), 'utf8'));
  return [...spawns.map(({position}) => position), [70.5, 5.3, 34], [71, 5.15, 31], [71.6, 1.55, 40.8]];
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [source, target, reportFile, seconds = '0', seed = '1'] = process.argv.slice(2);
  const result = await cullMap(await readFile(source), {starts: await startingPoints(), cache: source, seconds: +seconds, seed: +seed});
  const bound = JSON.parse(await readFile(new URL('../rc07-materials.json', import.meta.url), 'utf8'));
  const {bytes, stats} = writeSchool(result, bound), {air} = result;
  await writeFile(target, bytes);
  await writeFile(reportFile, JSON.stringify({stats, shut: air.shut, exits: air.exits}));
  say(`${stats.unseen} of ${stats.all} triangles are never seen (${(stats.unseen / stats.all * 100).toFixed(1)} %), ${stats.mended} narrow ones stay for company`);
  say(`${stats.pieces} pieces in ${stats.rooms} rooms, ${stats.materials} surfaces, ${stats.triangles} triangles (${stats.street} of them outside) and ${stats.repeated} more in ${stats.groups} groups of repeated furniture; ${(bytes.length / 1e6).toFixed(0)} MB`);
}
