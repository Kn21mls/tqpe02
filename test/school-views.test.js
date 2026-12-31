import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {gunzipSync} from 'node:zlib';
import {Box3, BoxGeometry, BufferGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera} from 'three';
import {beyond, createSchoolViews, packViews, readViews, viewKey, viewsFile} from '../school-views.js';
import {readV108MapSource} from '../tools/build-v108-map.mjs';
import {loadMapScene} from '../tools/check_map_geometry.js';

function school() {
  const model = new Group(), doors = new Map();
  const put = (name, x, y, z, size = 1) => {
    const mesh = new Mesh(new BoxGeometry(size, size, size), new MeshBasicMaterial({name}));
    mesh.position.set(x, y, z);
    model.add(mesh);
    return mesh;
  };
  const parts = {wall: put('wall_int', 2, 1, 2), poster: put('paper', 6, 1, 2, .3), lamp: put('led_panel', 9, 3, 2, .4)};
  const hinge = new Group();
  hinge.position.set(4, 0, 4);
  model.add(hinge);
  parts.door = new Mesh(new BoxGeometry(.9, 2, .05), new MeshBasicMaterial({name: 'door_oak'}));
  parts.door.position.set(.45, 1, 0);
  hinge.add(parts.door);
  doors.set(parts.door, hinge);
  parts.chairs = new InstancedMesh(new BoxGeometry(.4, .9, .4), new MeshBasicMaterial({name: 'chair_beech'}), 2);
  parts.chairs.setMatrixAt(0, new Matrix4().makeTranslation(1, .45, 6));
  parts.chairs.setMatrixAt(1, new Matrix4().makeTranslation(3, .45, 6));
  model.add(parts.chairs);
  model.updateMatrixWorld(true);
  return {model, parts, hinge, doors, meshes: Object.values(parts)};
}
// Places by hand: which of the things in `order` can be seen from there.
function table({meshes, doors}, places) {
  const keys = meshes.map(mesh => viewKey(mesh, doors.get(mesh)));
  const bits = sees => {
    const seen = new Uint8Array(Math.ceil(keys.length / 8));
    for (const mesh of sees) { const i = meshes.indexOf(mesh); seen[i >> 3] |= 1 << (i & 7); }
    return seen;
  };
  return readViews(packViews(keys, places.map(({sees, seesShut, ...place}) =>
    ({...place, seen: bits(sees), ...(seesShut && {shut: bits(seesShut)})}))));
}
function look(views, x, y, z) {
  const camera = new PerspectiveCamera();
  camera.position.set(x, y, z);
  views.begin(camera);
}
const drawn = ({parts}) => Object.entries(parts).filter(([, mesh]) => mesh.visible).map(([name]) => name).join();
const all = 'wall,poster,lamp,door,chairs';

test('leaves out what no place under the eye can see and puts it back after the frame', () => {
  const s = school(), {parts} = s, views = createSchoolViews(s.meshes, s.doors);
  look(views, 5.5, 1.6, 2.5);
  assert.equal(drawn(s), all, 'everything is drawn until the table is here');
  views.end();
  views.learn(table(s, [
    {x: 5, z: 2, low: .3, high: 2.8, sees: [parts.wall, parts.poster]},
    {x: 5, z: 2, low: 3.9, high: 6.4, sees: [parts.lamp]},
    {x: -3, z: 2, low: .3, high: 2.8, sees: [parts.door, parts.chairs]},
  ]));
  assert.equal(views.known, 5);
  look(views, 5.5, 1.6, 2.5); assert.equal(drawn(s), 'wall,poster'); views.end();
  assert.equal(drawn(s), all);
  look(views, 5.5, 5.4, 2.5); assert.equal(drawn(s), 'lamp', 'the floor above has its own view'); views.end();
  look(views, -2.5, 1.6, 2.5); assert.equal(drawn(s), 'door,chairs', 'negative squares too'); views.end();
  look(views, 5.5, 1.6, 2.5); assert.equal(drawn(s), 'wall,poster', 'and back again'); views.end();
});

test('draws everything where the table knows nothing', () => {
  const s = school(), views = createSchoolViews(s.meshes, s.doors);
  views.learn(table(s, [{x: 5, z: 2, low: .3, high: 2.8, sees: []}]));
  for (const place of [[7.5, 1.6, 2.5], [5.5, 3.4, 2.5], [5.5, -.4, 2.5]]) { look(views, ...place); assert.equal(drawn(s), all); views.end(); }
  look(views, 5.5, 1.6, 2.5); assert.equal(drawn(s), ''); views.end();
});

test('a thing the table was not made for is always drawn, a hidden one stays hidden', () => {
  const s = school(), full = table(s, [{x: 5, z: 2, low: .3, high: 2.8, sees: []}]);
  s.parts.poster.position.x += .5;
  s.parts.lamp.visible = false;
  s.model.updateMatrixWorld(true);
  const views = createSchoolViews(s.meshes, s.doors);
  views.learn(full);
  look(views, 5.5, 1.6, 2.5); assert.equal(drawn(s), 'poster');
  views.end(); assert.equal(drawn(s), 'wall,poster,door,chairs');
});

test('knows a door however far it stands open, and furniture that gave away a part', () => {
  const s = school(), {door, wall} = s.parts, key = viewKey(door, s.hinge);
  s.hinge.rotation.y = 1.2;
  s.model.updateMatrixWorld(true);
  assert.equal(viewKey(door, s.hinge), key);
  assert.notEqual(viewKey(door), key, 'only the hinge makes it the same');
  const views = createSchoolViews(s.meshes, s.doors);
  views.learn(table(s, [{x: 5, z: 2, low: .3, high: 2.8, sees: []}]));
  const less = new BufferGeometry();
  less.setAttribute('position', wall.geometry.attributes.position);
  less.setIndex([0, 1, 2]);
  wall.geometry = less;
  look(views, 5.5, 1.6, 2.5); assert.equal(drawn(s), ''); views.end();
});

test('a shut door hides the room behind it, an open one in sight brings it back', () => {
  const s = school(), {parts, hinge} = s, views = createSchoolViews(s.meshes, s.doors);
  views.learn(table(s, [
    {x: 5, z: 2, low: .3, high: 2.8, sees: [parts.wall, parts.door, parts.lamp, parts.chairs], seesShut: [parts.wall, parts.door]},
    {x: 8, z: 2, low: .3, high: 2.8, sees: [parts.wall, parts.door, parts.lamp], seesShut: [parts.wall]},
  ]));
  look(views, 5.5, 1.6, 2.5); assert.equal(drawn(s), 'wall,door'); views.end();
  hinge.rotation.y = .02;
  look(views, 5.5, 1.6, 2.5); assert.equal(drawn(s), 'wall,lamp,door,chairs', 'the first crack is enough'); views.end();
  look(views, 8.5, 1.6, 2.5); assert.equal(drawn(s), 'wall', 'a door out of sight changes nothing'); views.end();
  hinge.rotation.y = 0;
  look(views, 5.5, 1.6, 2.5); assert.equal(drawn(s), 'wall,door', 'and shut again'); views.end();
});

test('who flies is looked up above the heads, or in the street under the open sky', () => {
  const s = school(), {parts} = s, sky = [];
  const views = createSchoolViews(s.meshes, s.doors, ({x, y, z}) => { sky.push([x, y, z]); return x > 8; });
  const same = sees => ({sees, seesShut: sees});
  views.learn(table(s, [
    {x: 5, z: 2, low: .3, high: 2.8, ...same([parts.wall])},
    {kind: 1, x: 1, z: 0, low: 2.8, high: 6, ...same([parts.lamp])},
    {kind: 2, x: 0, z: 0, low: -1, high: 3.5, ...same([parts.poster])},
    {kind: 2, x: beyond, z: beyond, low: -50, high: 500, ...same([parts.wall, parts.poster])},
  ]));
  look(views, 5.5, 1.6, 2.5); assert.equal(drawn(s), 'wall'); views.end();
  assert.equal(sky.length, 0, 'on the floor nobody asks for the sky');
  look(views, 5.5, 4, 2.5); assert.equal(drawn(s), 'lamp'); views.end();
  look(views, 5.6, 4.1, 2.4); views.end();
  assert.equal(sky.length, 1, 'one look up a metre');
  look(views, 5.5, 7, 2.5); assert.equal(drawn(s), all, 'nobody has looked from there'); views.end();
  look(views, 9.5, 1.6, 2.5); assert.equal(drawn(s), 'poster'); views.end();
  look(views, 9.5, 9, 2.5); assert.equal(drawn(s), 'wall,poster', 'the rest of the street has one list'); views.end();
  look(views, 300, 1.6, 2.5); assert.equal(drawn(s), 'wall,poster'); views.end();
});

test('who flies beside a landing sees the stairs below it too', () => {
  const s = school(), {parts} = s, views = createSchoolViews(s.meshes, s.doors), camera = new PerspectiveCamera();
  views.learn(table(s, [
    {x: 5, z: 2, low: 3.9, high: 6.4, sees: [parts.wall, parts.poster]},
    {kind: 1, x: 1, z: 0, low: 2.8, high: 9, sees: [parts.lamp, parts.poster]},
  ]));
  camera.position.set(5.5, 5.4, 2.5);
  views.begin(camera); assert.equal(drawn(s), 'wall,poster', 'on foot the list of the floor is enough'); views.end();
  views.begin(camera, true); assert.equal(drawn(s), 'wall,poster,lamp'); views.end();
  views.begin(camera); assert.equal(drawn(s), 'wall,poster'); views.end();
});

test('a mesh that carries other meshes is never taken away with them', () => {
  const s = school(), views = createSchoolViews(s.meshes, s.doors);
  views.learn(table(s, [{x: 5, z: 2, low: .3, high: 2.8, sees: []}]));
  s.parts.wall.add(new Group());
  look(views, 5.5, 1.6, 2.5); assert.equal(drawn(s), 'wall'); views.end();
});

test('keeps a place as its difference from the one nearby that is most like it', () => {
  // Two rooms side by side: next in the list always stands a place of the other one.
  const row = 40, bits = seed => Uint8Array.from({length: row}, (_, n) => (n * 37 + seed * 101) % 255 + 1);
  const rooms = [bits(1), bits(2)], shut = rooms.map(seen => seen.map(byte => byte & 0xf0)), places = [];
  for (let z = 0; z < 30; z++) for (const x of [0, 1]) places.push({x, z, low: 0, high: 2, seen: rooms[x], shut: shut[x]});
  places.push({kind: 1, x: 0, z: 0, low: 3, high: 6, seen: rooms[1]}, {kind: 2, x: 0, z: 0, low: 0, high: 9, seen: rooms[0], shut: shut[0]});
  const keys = Array.from({length: row * 8}, (_, i) => i + 1), packed = packViews(keys, places);
  const table = readViews(packed), rows = packed.subarray(20 + keys.length * 4 + places.length * 10);
  for (const {x, z, seen, shut = seen, kind} of places) {
    const [place] = table.places.get((kind ? kind + ':' : '') + x + ',' + z);
    assert.deepEqual(place.seen, seen);
    assert.deepEqual(place.shut, shut);
  }
  assert.equal(table.places.size, places.length);
  const written = [...Array(rows.length / row).keys()].filter(i => rows.subarray(i * row, (i + 1) * row).some(Boolean));
  assert.deepEqual(written.map(i => i % places.length).filter(i => i > 1 && i < 60), [], 'each room is written down once');
});

test('refuses a damaged table', () => {
  const s = school(), good = packViews([1, 2, 3], [{x: 0, z: 0, low: 0, high: 2, seen: new Uint8Array([5])}]);
  assert.deepEqual([...readViews(good).places.get('0,0')[0].seen], [5]);
  assert.throws(() => readViews(good.slice(0, -1)), /Incomplete/);
  assert.throws(() => readViews(new Uint8Array(40)), /Unknown/);
  const lost = good.slice(); new DataView(lost.buffer).setUint16(20 + 3 * 4 + 8, 1, true);
  assert.throws(() => readViews(lost), /Damaged/, 'a place cannot be like one before the first');
  assert.match(viewsFile('e882bb31e690fcdcffff'), /^maps\/views-v1-e882bb31e690fcdc\.bin\.gz$/);
});

for (const [name, manifest, solo] of [['the round', 'school-map.json', false], ['Free Play', 'school-v108.json', true]]) {
  test('the table of ' + name + ' belongs to the map in the game and covers it', async () => {
    const data = new URL('../dist/room-305/', import.meta.url);
    const map = JSON.parse(await readFile(new URL(manifest, data)));
    const file = await readFile(new URL(viewsFile(map.geometry.sha256), data));
    assert.ok(file.length < 700_000, 'it stays a small download: ' + file.length);
    const {order, places} = readViews(gunzipSync(file));
    assert.ok(order.size > (solo ? 1000 : 1100) && places.size > 5000, order.size + ' things, ' + places.size + ' places');
    let sum = 0, rows = 0;
    for (const levels of places.values()) for (const {seen} of levels) {
      rows++;
      for (const byte of seen) for (let bits = byte; bits; bits &= bits - 1) sum++;
    }
    assert.ok(sum / rows > 60 && sum / rows < order.size * .6, 'on average ' + sum / rows + ' things in reach');
    for (const {position: [x, y, z]} of map.spawns)
      assert.ok(places.get(Math.floor(x) + ',' + Math.floor(z))?.some(({low, high}) => y >= low && y <= high), `a player may appear at ${x} ${y} ${z}`);
  });
}

// The tool once looked no further than 220 metres, and its own check neither.
test('the street of Free Play goes on to the houses far behind the school', async () => {
  const data = new URL('../dist/room-305/', import.meta.url);
  const {geometry} = JSON.parse(await readFile(new URL('school-v108.json', data)));
  const {order, places} = readViews(gunzipSync(await readFile(new URL(viewsFile(geometry.sha256), data))));
  const [{seen}] = places.get('2:' + beyond + ',' + beyond), scene = await loadMapScene(await readV108MapSource(geometry));
  const box = new Box3(), far = [];
  scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    const {min, max} = box.setFromObject(mesh), away = Math.hypot(Math.max(min.x - 70, 0, 70 - max.x), Math.max(min.z - 49, 0, 49 - max.z));
    if (max.y > 3 && away > 250) far.push([mesh.material.name, order.get(viewKey(mesh))]);
  });
  assert.ok(far.length > 15, far.length + ' things stand far away');
  assert.deepEqual(far.filter(([, i]) => i === undefined || !(seen[i >> 3] & 1 << (i & 7))), []);
});
