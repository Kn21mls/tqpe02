import {Box3, Vector3} from 'three';

// What can be seen from every square metre of the school, worked out once by
// tools/build-school-views.mjs. The game leaves out of the picture the things
// that stand entirely behind walls: in a corridor that is most of the school.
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

// File: magic, things, places, their keys, the places (x, z, lowest and highest
// eye in 5 cm steps, sorted by x and z), then one row of bits per place, each
// row as its difference from the row before.
const magic = 0x3153564e; // "NVS1"
export const eyeStep = .05;
export const viewsFile = geometry => 'maps/views-v1-' + geometry.slice(0, 16) + '.bin.gz';

export function packViews(keys, places) {
  const row = Math.ceil(keys.length / 8), head = 12 + keys.length * 4 + places.length * 8;
  const bytes = new Uint8Array(head + row * places.length), data = new DataView(bytes.buffer);
  data.setUint32(0, magic, true);
  data.setUint32(4, keys.length, true);
  data.setUint32(8, places.length, true);
  keys.forEach((key, i) => data.setUint32(12 + i * 4, key, true));
  let last = new Uint8Array(row);
  places.forEach(({x, z, low, high, seen}, i) => {
    const at = 12 + keys.length * 4 + i * 8;
    [x, z, Math.floor(low / eyeStep), Math.ceil(high / eyeStep)].forEach((value, n) => data.setInt16(at + n * 2, value, true));
    for (let n = 0; n < row; n++) bytes[head + i * row + n] = seen[n] ^ last[n];
    last = seen;
  });
  return bytes;
}

export function readViews(buffer) {
  const bytes = new Uint8Array(buffer), data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12 || data.getUint32(0, true) !== magic) throw Error('Unknown visibility table');
  const things = data.getUint32(4, true), count = data.getUint32(8, true), row = Math.ceil(things / 8);
  const head = 12 + things * 4 + count * 8;
  if (bytes.length !== head + row * count) throw Error('Incomplete visibility table');
  const order = new Map(), places = new Map(), rows = bytes.slice(head);
  for (let i = 0; i < things; i++) order.set(data.getUint32(12 + i * 4, true), i);
  for (let i = row; i < rows.length; i++) rows[i] ^= rows[i - row];
  for (let i = 0; i < count; i++) {
    const [x, z, low, high] = [0, 2, 4, 6].map(n => data.getInt16(12 + things * 4 + i * 8 + n, true));
    const name = x + ',' + z;
    if (!places.has(name)) places.set(name, []);
    places.get(name).push({low: low * eyeStep, high: high * eyeStep, seen: rows.subarray(i * row, (i + 1) * row)});
  }
  return {order, places};
}

// Made when the school is put up: furniture and lockers give away parts of their
// shape during play and would not be recognised later. What is left of them
// never reaches beyond the original, so the table stays true.
export function createSchoolViews(meshes, doors) {
  const named = [];
  for (const mesh of meshes) {
    const key = mesh.children.length ? 0 : viewKey(mesh, doors?.get(mesh));
    if (key) named.push({mesh, key});
  }
  let known = [], places = new Map(), last = '', away = [];
  const unseen = new Map(), hidden = [];
  // Everything that no place under this eye can see. Off the map: nothing.
  function lookUp({x, y, z}) {
    const name = Math.floor(x) + ',' + Math.floor(z);
    const here = (places.get(name) ?? []).filter(({low, high}) => y >= low && y <= high);
    const place = here.length ? name + ':' + here.map(({low}) => low).join() : '';
    if (place === last) return away;
    last = place;
    if (!place) return away = [];
    if (!unseen.has(place)) {
      if (unseen.size > 200) unseen.clear();
      unseen.set(place, known.filter(({byte, bit}) => !here.some(({seen}) => seen[byte] & bit)).map(({mesh}) => mesh));
    }
    return away = unseen.get(place);
  }
  return {
    get known() { return known.length; },
    learn(table) {
      ({places} = table);
      known = named.flatMap(({mesh, key}) => {
        const index = table.order.get(key);
        return index === undefined ? [] : [{mesh, byte: index >> 3, bit: 1 << (index & 7)}];
      });
      unseen.clear();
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
