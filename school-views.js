import {Box3, Vector3} from 'three';

// What can be seen from every square metre of the school, worked out once by
// tools/build-school-views.mjs. The game leaves out of the picture the things
// that stand entirely behind walls: in a corridor that is most of the school.
//
// Doors decide a lot: with every door in sight shut, the classrooms behind them
// are left out as well. So a place has two lists, for shut and for open doors.
//
// A place is a square metre of floor with the air a head can be in. Whoever flies
// higher is looked up in squares of four metres, under the open sky in squares of
// twelve; one more place stands for the rest of the street.
//
// A thing is known by its material and its place, so a map the table was not
// made for, or a piece added later, matches nothing and is always drawn.
const box = new Box3(), pivot = new Vector3();
const cm = value => Math.round(value * 100);

export function viewKey(mesh, hinge) {
  const {geometry, material} = mesh;
  if (!geometry || !material || Array.isArray(material) || mesh.isSkinnedMesh) return 0;
  const parts = [material.name, geometry.index?.count ?? 0, mesh.isInstancedMesh ? mesh.count : 0];
  // A door is known by its hinge: its own place depends on how far it stands open.
  if (hinge) {
    pivot.setFromMatrixPosition(hinge.matrixWorld);
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    parts.push(cm(pivot.x), cm(pivot.y), cm(pivot.z), cm(geometry.boundingSphere.radius));
  } else {
    if (mesh.isInstancedMesh) {
      if (!mesh.boundingBox) mesh.computeBoundingBox();
      box.copy(mesh.boundingBox);
    } else {
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      box.copy(geometry.boundingBox);
    }
    box.applyMatrix4(mesh.matrixWorld);
    parts.push(...box.min.toArray().map(cm), ...box.max.toArray().map(cm));
  }
  let hash = 2166136261;
  for (const char of parts.join('|')) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return hash >>> 0 || 1;
}

export const squares = [1, 4, 12], beyond = 9999;
const square = (kind, x, z) => (kind ? kind + ':' : '') + Math.floor(x / squares[kind]) + ',' + Math.floor(z / squares[kind]);

// File: magic, things, places, their keys, the places (x, z, lowest and highest
// eye in 5 cm steps, sorted by x and z), then one row of bits per place, each
// row as its difference from the row before. "NVS2" also says how many of the
// last places are of the second and of the third kind, and adds another set of
// rows: what is seen while every door is shut, as the difference from the first.
const magic = 0x3153564e, magicDoors = 0x3253564e; // "NVS1", "NVS2"
export const eyeStep = .05;
export const viewsFile = geometry => 'maps/views-v1-' + geometry.slice(0, 16) + '.bin.gz';

export function packViews(keys, places) {
  const doors = places.some(({shut, kind}) => shut || kind), start = doors ? 20 : 12;
  const row = Math.ceil(keys.length / 8), head = start + keys.length * 4 + places.length * 8;
  const bytes = new Uint8Array(head + row * places.length * (doors ? 2 : 1)), data = new DataView(bytes.buffer);
  if (places.some(({kind = 0}, i) => i && kind < (places[i - 1].kind ?? 0))) throw Error('Places must be sorted by kind');
  data.setUint32(0, doors ? magicDoors : magic, true);
  data.setUint32(4, keys.length, true);
  data.setUint32(8, places.length, true);
  if (doors) for (const kind of [1, 2]) data.setUint32(8 + kind * 4, places.filter(place => place.kind === kind).length, true);
  keys.forEach((key, i) => data.setUint32(start + i * 4, key, true));
  let last = new Uint8Array(row);
  places.forEach(({x, z, low, high, seen}, i) => {
    const at = start + keys.length * 4 + i * 8;
    [x, z, Math.floor(low / eyeStep), Math.ceil(high / eyeStep)].forEach((value, n) => data.setInt16(at + n * 2, value, true));
    for (let n = 0; n < row; n++) bytes[head + i * row + n] = seen[n] ^ last[n];
    last = seen;
  });
  if (doors) places.forEach(({seen, shut = seen}, i) => {
    for (let n = 0; n < row; n++) bytes[head + (places.length + i) * row + n] = shut[n] ^ seen[n];
  });
  return bytes;
}

export function readViews(buffer) {
  const bytes = new Uint8Array(buffer), data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const kind = bytes.length < 20 ? 0 : data.getUint32(0, true), doors = kind === magicDoors, start = doors ? 20 : 12;
  if (kind !== magic && !doors) throw Error('Unknown visibility table');
  const things = data.getUint32(4, true), count = data.getUint32(8, true), row = Math.ceil(things / 8);
  const [upper, open] = doors ? [data.getUint32(12, true), data.getUint32(16, true)] : [0, 0];
  const head = start + things * 4 + count * 8, first = row * count;
  if (bytes.length !== head + first * (doors ? 2 : 1)) throw Error('Incomplete visibility table');
  const order = new Map(), places = new Map(), rows = bytes.slice(head);
  for (let i = 0; i < things; i++) order.set(data.getUint32(start + i * 4, true), i);
  for (let i = row; i < first; i++) rows[i] ^= rows[i - row];
  for (let i = first; i < rows.length; i++) rows[i] ^= rows[i - first];
  for (let i = 0; i < count; i++) {
    const [x, z, low, high] = [0, 2, 4, 6].map(n => data.getInt16(start + things * 4 + i * 8 + n, true));
    const kind = i < count - upper - open ? 0 : i < count - open ? 1 : 2, name = (kind ? kind + ':' : '') + x + ',' + z;
    if (!places.has(name)) places.set(name, []);
    const seen = rows.subarray(i * row, (i + 1) * row);
    places.get(name).push({low: low * eyeStep, high: high * eyeStep, seen, shut: doors ? rows.subarray(first + i * row, first + (i + 1) * row) : seen});
  }
  return {order, places};
}

// Made when the school is put up: furniture and lockers give away parts of their
// shape during play and would not be recognised later. What is left of them
// never reaches beyond the original, so the table stays true. `openSky` tells
// whether nothing of the school is above a point.
export function createSchoolViews(meshes, doors, openSky = () => false) {
  const named = [];
  for (const mesh of meshes) {
    const hinge = doors?.get(mesh), key = mesh.children.length ? 0 : viewKey(mesh, hinge);
    if (key) named.push({mesh, key, hinge});
  }
  let known = [], places = new Map(), last = '', away = [], leaves = [], metre = '', outside = false;
  const unseen = new Map(), inSight = new Map(), hidden = [];
  const ajar = hinge => Math.abs(hinge.rotation.y) > 1e-4;
  const nothing = [];
  const at = (kind, {x, y, z}) => (places.get(square(kind, x, z)) ?? nothing).filter(({low, high}) => y >= low && y <= high);
  function placesOf(eye) {
    const floor = at(0, eye);
    if (floor.length) return floor;
    const now = Math.floor(eye.x) + ',' + Math.floor(eye.y) + ',' + Math.floor(eye.z);
    if (now !== metre) { metre = now; outside = openSky(eye); }
    const air = at(outside ? 2 : 1, eye);
    return air.length || !outside ? air : places.get('2:' + beyond + ',' + beyond) ?? nothing;
  }
  // Everything that no place under this eye can see. Off the map: nothing.
  // Shut doors hide what is behind them. A door that cannot be seen itself
  // from here changes nothing, however far it stands open.
  function lookUp(eye) {
    const here = placesOf(eye), place = here.map(({id}) => id).join();
    if (place) {
      if (!inSight.has(place)) inSight.set(place, [...new Set(known.filter(({hinge, byte, bit}) => hinge && here.some(({shut}) => shut[byte] & bit)).map(({hinge}) => hinge))]);
      leaves = inSight.get(place);
    }
    const set = place && !leaves.some(ajar) ? 'shut' : 'seen', state = place && set + ' ' + place;
    if (state === last) return away;
    last = state;
    if (!place) return away = nothing;
    if (!unseen.has(state)) {
      if (unseen.size > 200) unseen.clear();
      unseen.set(state, known.filter(({byte, bit}) => !here.some(place => place[set][byte] & bit)).map(({mesh}) => mesh));
    }
    return away = unseen.get(state);
  }
  return {
    get known() { return known.length; },
    learn(table) {
      ({places} = table);
      let id = 0;
      for (const levels of places.values()) for (const level of levels) level.id = ++id;
      metre = '';
      known = named.flatMap(({mesh, key, hinge}) => {
        const index = table.order.get(key);
        return index === undefined ? [] : [{mesh, hinge, byte: index >> 3, bit: 1 << (index & 7)}];
      });
      unseen.clear();
      inSight.clear();
      last = '';
      away = [];
    },
    begin(camera) {
      for (const mesh of lookUp(camera.position)) if (mesh.visible && !mesh.children.length) { mesh.visible = false; hidden.push(mesh); }
      return hidden.length;
    },
    end() {
      for (const mesh of hidden) mesh.visible = true;
      hidden.length = 0;
    },
  };
}
