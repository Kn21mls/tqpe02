// Runs inside the game page, see ../build-school-views.mjs. Finds where a player
// can stand, looks around from there with the graphics card and notes which
// things reach the picture.
import {Box3, Matrix4, Vector3} from 'three';
import {createArenaRaycast} from '../../hunt-arena.js';
import {hardwareMaterials, propProfiles} from '../../school-props.js';
import {viewKey} from '../../school-views.js';

const tile = .5, down = new Vector3(0, -1, 0), up = new Vector3(0, 1, 0);
const eyes = {low: [.5, 1.9], high: [1.2, 2.6]}, lowEye = .3, highEye = 2.8;
// Only the building itself hides things: not what opens, moves or lets light through.
const loose = /locker|cabinet|glass|glaz|glaze|стекл|глазур|curtain|blind|жалюзи/i;
function isWall(mesh, hinge) {
  const {material} = mesh, name = material.name ?? '';
  return !hinge && !material.transparent && !material.alphaTest && !material.alphaMap && material.depthWrite && material.depthTest &&
    !material.polygonOffset && !material.wireframe && !loose.test(name) && !hardwareMaterials.test(name) &&
    !propProfiles.some(({test}) => test.test(name));
}

// The game calls this when a school is put up, before furniture and lockers give
// away parts of their shape. The last school of the page counts.
let school;
window.nisSchoolStands = ({meshes, doors, map}) => {
  const things = new Map(), skipped = [];
  for (const mesh of meshes) {
    const hinge = doors.get(mesh), key = mesh.children.length || !mesh.geometry?.attributes.position ? 0 : viewKey(mesh, hinge);
    if (!key) { skipped.push(mesh.material?.name ?? mesh.name); continue; }
    if (!things.has(key)) things.set(key, []);
    things.get(key).push({mesh, hinge, geometry: mesh.geometry, copies: mesh.isInstancedMesh ? mesh.instanceMatrix.array.slice() : null, wall: isWall(mesh, hinge)});
  }
  school = {things, skipped, meshes: [...meshes], doors: new Map(doors), map};
};

// Doors count wherever they may swing to: the box around the leaf in every pose.
const boxFaces = [0,1,3, 0,3,2, 4,6,7, 4,7,5, 0,4,5, 0,5,1, 2,3,7, 2,7,6, 0,2,6, 0,6,4, 1,5,7, 1,7,3];
function swept({mesh, hinge, geometry}) {
  const bounds = new Box3(), point = new Vector3(), local = new Matrix4(), turn = new Matrix4();
  const {index, attributes: {position}} = geometry, used = new Set();
  for (let i = 0; i < index.count; i++) used.add(index.getX(i));
  hinge.updateWorldMatrix(true, false);
  mesh.updateWorldMatrix(true, false);
  local.copy(hinge.matrixWorld).invert().multiply(mesh.matrixWorld);
  const rest = hinge.matrixWorld.clone().multiply(new Matrix4().makeRotationY(-hinge.rotation.y));
  const points = [...used].map(i => new Vector3().fromBufferAttribute(position, i).applyMatrix4(local));
  for (let angle = -95; angle <= 95; angle += 9.5) {
    turn.copy(rest).multiply(new Matrix4().makeRotationY(angle * Math.PI / 180));
    for (const p of points) bounds.expandByPoint(point.copy(p).applyMatrix4(turn));
  }
  const {min, max} = bounds, corners = [];
  for (let i = 0; i < 8; i++) corners.push(i & 4 ? max.x : min.x, i & 2 ? max.y : min.y, i & 1 ? max.z : min.z);
  return {corners, faces: boxFaces};
}

function buildGeometry(things) {
  const ids = [...things.keys()], positions = [], owners = [], faces = {wall: [], both: [], rest: []}, parts = {wall: [], both: [], rest: []};
  const point = new Vector3(), matrix = new Matrix4();
  let vertices = 0;
  const add = (id, kind, corners, index) => {
    const start = faces[kind].length, bounds = new Box3();
    for (let i = 0; i < corners.length; i += 3) {
      positions.push(corners[i], corners[i + 1], corners[i + 2]);
      owners.push(id);
      bounds.expandByPoint(point.set(corners[i], corners[i + 1], corners[i + 2]));
    }
    for (const i of index) faces[kind].push(vertices + i);
    vertices += corners.length / 3;
    // Copies of one thing standing side by side are one draw for the card.
    const last = parts[kind].at(-1);
    if (last?.id === id && last.bounds.clone().union(bounds).getSize(point).length() < 12) {
      last.count += index.length;
      last.bounds.union(bounds);
    } else parts[kind].push({id, start, count: index.length, bounds});
  };
  ids.forEach((key, order) => {
    for (const thing of things.get(key)) {
      const {mesh, hinge, wall, geometry, copies: matrices} = thing;
      const id = order + 1;
      if (hinge) { const {corners, faces} = swept(thing); add(id, 'rest', corners, faces); continue; }
      const {position} = geometry.attributes, index = geometry.index;
      const total = index?.count ?? position.count, copies = matrices ? mesh.count : 1;
      const near = copy => Math.floor(matrices[copy * 16 + 12] / 6) * 1000 + Math.floor(matrices[copy * 16 + 14] / 6);
      for (const copy of matrices ? [...Array(copies).keys()].sort((a, b) => near(a) - near(b)) : [0]) {
        matrix.copy(mesh.matrixWorld);
        if (matrices) matrix.multiply(new Matrix4().fromArray(matrices, copy * 16));
        const mirrored = matrix.determinant() < 0, back = mesh.material.side === 1, renamed = new Map(), corners = [], list = [];
        for (let i = 0; i < total; i++) {
          const source = index ? index.getX(i) : i;
          let own = renamed.get(source);
          if (own === undefined) {
            renamed.set(source, own = corners.length / 3);
            point.fromBufferAttribute(position, source).applyMatrix4(matrix);
            corners.push(point.x, point.y, point.z);
          }
          list.push(own);
        }
        if (mirrored !== back) for (let i = 0; i < list.length; i += 3) [list[i + 1], list[i + 2]] = [list[i + 2], list[i + 1]];
        add(id, !wall ? 'rest' : mesh.material.side === 2 ? 'both' : 'wall', corners, list);
      }
    }
  });
  return {ids, positions: new Float32Array(positions), owners: new Uint32Array(owners), faces, parts};
}

function createEye(geometry, size) {
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2', {antialias: false, powerPreference: 'high-performance'});
  const multi = gl.getExtension('WEBGL_multi_draw');
  if (!multi) throw Error('WEBGL_multi_draw is needed');
  const compile = (type, text) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, text); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    return shader;
  };
  const link = (vertex, fragment) => {
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    return program;
  };
  // The number is not "flat": Metal would rebuild every index list for that word.
  // What is not a wall comes 1.5 cm closer: a notice must not sink into its wall.
  const program = link(`#version 300 es
    layout(location=0) in vec3 position; layout(location=1) in uint owner;
    uniform mat4 view; uniform vec3 eye; uniform float nearer; uniform highp usampler2D known;
    out float id;
    void main() {
      id = float(owner);
      vec3 away = position - eye;
      gl_Position = view * vec4(eye + away * (1. - nearer / max(length(away), .05)), 1.);
      if (texelFetch(known, ivec2(int(owner) & 1023, int(owner) >> 10), 0).r != 0u) gl_Position = vec4(2., 2., 2., 1.);
    }`, `#version 300 es
    precision highp float; in float id; out vec4 color;
    void main() { float n = floor(id + .5), high = floor(n / 256.); color = vec4(n - high * 256., high, 0., 255.) / 255.; }`);
  // Which numbers are in the picture: every pixel lights the point of its number
  // in a small list, so that only the list has to come back from the card.
  const counter = link(`#version 300 es
    uniform highp sampler2D picture;
    float idAt(ivec2 at) { vec4 c = texelFetch(picture, at, 0) * 255.; return floor(c.r + c.g * 256. + .5); }
    void main() {
      int width = textureSize(picture, 0).x; ivec2 at = ivec2(gl_VertexID % width, gl_VertexID / width);
      float id = idAt(at);
      bool again = at.x > 0 && idAt(at - ivec2(1, 0)) == id;
      gl_PointSize = 1.;
      gl_Position = id < .5 || again ? vec4(2., 2., 2., 1.) : vec4((mod(id, 64.) + .5) / 32. - 1., (floor(id / 64.) + .5) / 32. - 1., 0., 1.);
    }`, `#version 300 es
    precision highp float; out vec4 color; void main() { color = vec4(1.); }`);
  gl.useProgram(program);
  const at = name => gl.getUniformLocation(program, name);
  const [viewAt, eyeAt, nearerAt] = ['view', 'eye', 'nearer'].map(at);
  const fill = (target, data) => { gl.bindBuffer(target, gl.createBuffer()); gl.bufferData(target, data, gl.STATIC_DRAW); };
  const kinds = {};
  const place = gl.createBuffer(), owner = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, place); gl.bufferData(gl.ARRAY_BUFFER, geometry.positions, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, owner); gl.bufferData(gl.ARRAY_BUFFER, geometry.owners, gl.STATIC_DRAW);
  for (const kind of ['wall', 'both', 'rest']) {
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, place); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, owner); gl.enableVertexAttribArray(1); gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_INT, 0, 0);
    fill(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(geometry.faces[kind]));
    const parts = geometry.parts[kind];
    kinds[kind] = {array, parts, starts: new Int32Array(parts.length), counts: new Int32Array(parts.length)};
  }
  const width = size * 3, height = size * 2;
  const color = gl.createTexture(), depth = gl.createRenderbuffer(), frame = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
  const picture = (texture, w, h) => {
    gl.bindTexture(gl.TEXTURE_2D, texture); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  };
  picture(color, width, height);
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT32F, width, height);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  const list = gl.createFramebuffer(), blank = gl.createVertexArray();
  gl.bindFramebuffer(gl.FRAMEBUFFER, list);
  picture(gl.createTexture(), 64, 64);
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
  if (geometry.ids.length > 4000) throw Error('Too many things for the list');
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.clearColor(0, 0, 0, 0);
  const known = new Uint8Array(1024 * 4), table = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, table);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8UI, 1024, 4, 0, gl.RED_INTEGER, gl.UNSIGNED_BYTE, known);
  const pixels = new Uint8Array(64 * 64 * 4);
  // Six square views, a quarter turn each: projection × rotation, written out.
  const near = .04, far = 220, a = (far + near) / (near - far), b = 2 * far * near / (near - far);
  const sides = [[0,0,-1, 0,1,0], [0,0,1, 0,1,0], [1,0,0, 0,1,0], [-1,0,0, 0,1,0], [0,1,0, 0,0,1], [0,-1,0, 0,0,-1]].map(([x,y,z, ux,uy,uz]) => ({
    f: [x, y, z], u: [ux, uy, uz], r: [y * uz - z * uy, z * ux - x * uz, x * uy - y * ux]}));
  const matrices = sides.map(() => new Float32Array(16));
  const dot = (v, x, y, z) => v[0] * x + v[1] * y + v[2] * z;
  // A box is outside a view when all of it is past one of the four slanted sides.
  function inView({min, max}, {f, u, r}, x, y, z) {
    const cx = (min.x + max.x) / 2 - x, cy = (min.y + max.y) / 2 - y, cz = (min.z + max.z) / 2 - z;
    const hx = (max.x - min.x) / 2 + .02, hy = (max.y - min.y) / 2 + .02, hz = (max.z - min.z) / 2 + .02;
    for (const [v, sign] of [[u, 1], [u, -1], [r, 1], [r, -1]]) {
      const nx = f[0] + sign * v[0], ny = f[1] + sign * v[1], nz = f[2] + sign * v[2];
      if (nx * cx + ny * cy + nz * cz + Math.abs(nx) * hx + Math.abs(ny) * hy + Math.abs(nz) * hz < 0) return false;
    }
    return true;
  }
  function draw(names, x, y, z, skip) {
    sides.forEach((side, i) => {
      gl.viewport(i % 3 * size, Math.floor(i / 3) * size, size, size);
      gl.uniformMatrix4fv(viewAt, false, matrices[i]);
      for (const name of names) {
        const kind = kinds[name];
        let n = 0;
        for (const part of kind.parts) {
          if (skip && skip(part) || !inView(part.bounds, side, x, y, z)) continue;
          kind.starts[n] = part.start * 4; kind.counts[n++] = part.count;
        }
        if (!n) continue;
        if (name === 'wall') gl.enable(gl.CULL_FACE); else gl.disable(gl.CULL_FACE);
        gl.bindVertexArray(kind.array);
        multi.multiDrawElementsWEBGL(gl.TRIANGLES, kind.counts, 0, gl.UNSIGNED_INT, kind.starts, 0, n);
      }
    });
  }
  function read(found) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, list);
    gl.useProgram(counter);
    gl.bindTexture(gl.TEXTURE_2D, color);
    gl.bindVertexArray(blank);
    gl.disable(gl.DEPTH_TEST);
    gl.viewport(0, 0, 64, 64);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.POINTS, 0, width * height);
    gl.readPixels(0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(program);
    gl.bindTexture(gl.TEXTURE_2D, table);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    let fresh = 0;
    for (let id = 1; id < 4096; id++) if (pixels[id * 4] && !found[id]) { found[id] = 1; fresh++; }
    return fresh;
  }
  const upload = found => gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1024, 4, gl.RED_INTEGER, gl.UNSIGNED_BYTE, found);
  const nothing = new Uint8Array(1024 * 4);
  let rounds = 0;
  return {
    // How many pixels of the last picture belong to each thing the list lacks.
    missing(x, y, z, list) {
      const all = new Uint8Array(1024 * 4), lost = new Map(), raw = new Uint8Array(width * height * 4);
      this.look(x, y, z, all);
      const count = () => {
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, raw);
        for (let i = 0; i < raw.length; i += 4) {
          const id = raw[i] + raw[i + 1] * 256;
          if (id && !list[id]) lost.set(id, (lost.get(id) ?? 0) + 1);
        }
      };
      if (!all.some((seen, id) => seen && !list[id])) return lost;
      this.look(x, y, z, new Uint8Array(1024 * 4), false);
      count();
      // Hide what the list has, draw the rest over the walls.
      gl.uniform1f(nearerAt, .015);
      gl.depthMask(false);
      upload(list);
      gl.clear(gl.COLOR_BUFFER_BIT);
      draw(['rest'], x, y, z, part => list[part.id]);
      count();
      return lost;
    },
    found: () => new Uint8Array(1024 * 4),
    get rounds() { return rounds; },
    // `found` already holds what the same place saw from elsewhere: no need to look for it again.
    look(x, y, z, found, rest = true) {
      gl.uniform3f(eyeAt, x, y, z);
      sides.forEach(({f, u, r}, i) => {
        const m = matrices[i];
        m.set([r[0], u[0], -a * f[0], f[0], r[1], u[1], -a * f[1], f[1], r[2], u[2], -a * f[2], f[2],
          -dot(r, x, y, z), -dot(u, x, y, z), a * dot(f, x, y, z) + b, -dot(f, x, y, z)]);
      });
      upload(nothing);
      gl.uniform1f(nearerAt, 0);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      draw(['wall', 'both'], x, y, z);
      read(found);
      if (!rest) return;
      // Things that hide nothing cover each other in this picture. Take away the
      // ones already found and look again until there is nothing new.
      gl.uniform1f(nearerAt, .015);
      gl.depthMask(false);
      for (let i = 0; i < 40; i++) {
        rounds++;
        upload(found);
        gl.clear(gl.COLOR_BUFFER_BIT);
        draw(['rest'], x, y, z, part => found[part.id]);
        if (!read(found)) break;
      }
    },
  };
}

function findGround(school, seeds) {
  const solid = school.meshes.filter(mesh => {
    const name = mesh.material?.name ?? '';
    return !school.doors.has(mesh) && mesh.geometry?.boundsTree && !hardwareMaterials.test(name) && !propProfiles.some(({test}) => test.test(name)) && !loose.test(name) || /glass|стекл|glaz/i.test(name) && !school.doors.has(mesh);
  });
  const hit = createArenaRaycast(solid), from = new Vector3(), step = new Vector3(), tiles = new Map(), queue = [];
  const floorAt = (x, y, z) => hit(from.set(x, y, z), down, 1.9)?.point.y;
  const put = (i, k, floor) => {
    const name = i + ',' + k + ',' + Math.round(floor / .6);
    const near = [-1, 0, 1].some(n => Math.abs((tiles.get(i + ',' + k + ',' + (Math.round(floor / .6) + n))?.floor ?? 99) - floor) < .3);
    if (near) return;
    // Under the open sky everything is drawn: the yard is no place to play in.
    const ceiling = hit(from.set(i * tile, floor + .3, k * tile), up, 16)?.distance;
    if (ceiling === undefined) return;
    const spot = {i, k, floor, top: floor + .3 + ceiling};
    tiles.set(name, spot); queue.push(spot);
  };
  for (const [x, y, z] of seeds) {
    const i = Math.round(x / tile), k = Math.round(z / tile), floor = floorAt(i * tile, y + .1, k * tile);
    if (floor !== undefined) put(i, k, floor);
  }
  for (let n = 0; n < queue.length; n++) {
    const {i, k, floor} = queue[n];
    for (const [di, dk] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      step.set(di, 0, dk);
      if ([.55, 1.1, 1.6].some(height => hit(from.set(i * tile, floor + height, k * tile), step, tile + .02))) continue;
      const next = floorAt((i + di) * tile, floor + .5, (k + dk) * tile);
      if (next !== undefined && floor - next < 1.3) put(i + di, k + dk, next);
    }
  }
  return {ground: queue, hit};
}

// One place: a square metre and everything within 25 cm of it, on one floor.
function makePlaces(ground) {
  const columns = new Map();
  for (const spot of ground) for (const x of [Math.floor((spot.i - .5) * tile), Math.floor((spot.i + .5) * tile)])
    for (const z of [Math.floor((spot.k - .5) * tile), Math.floor((spot.k + .5) * tile)]) {
      const name = x + ',' + z;
      if (!columns.has(name)) columns.set(name, {x, z, spots: new Set()});
      columns.get(name).spots.add(spot);
    }
  const places = [];
  for (const {x, z, spots} of columns.values()) {
    let place;
    for (const spot of [...spots].sort((a, b) => a.floor - b.floor)) {
      if (!place || spot.floor - place.last > 1.2) places.push(place = {x, z, low: spot.floor + lowEye, spots: []});
      place.last = spot.floor;
      place.high = spot.floor + highEye;
      place.spots.push(spot);
    }
  }
  return places;
}

window.schoolViews = {
  makeEye(size) { return createEye(this.geometry, size); },
  get stands() { return Boolean(school); },
  keys() { return [...school.things.keys()]; },
  // `common`: what another school on the same map has too. The rest hides nothing,
  // so one table is true for both.
  prepare({size = 512, common} = {}) {
    const {things, skipped, map} = school, shared = common && new Set(common);
    if (shared) for (const [key, list] of things) if (!shared.has(key)) for (const thing of list) thing.wall = false;
    nisScene().renderer.setAnimationLoop(null);
    const geometry = buildGeometry(things);
    this.geometry = geometry;
    this.names = geometry.ids.map(key => things.get(key)[0].mesh.material.name + (things.get(key)[0].hinge ? ' (door)' : ''));
    this.eye = createEye(geometry, size);
    Object.assign(this, findGround(school, map.spawns.map(({position}) => position)));
    this.places = makePlaces(this.ground);
    this.seen = new Map(this.places.map(place => [place, this.eye.found()]));
    for (const place of this.places) for (const spot of place.spots) (spot.places ??= []).push(place);
    // Every second tile, like the dark squares of a chessboard; all of them in a nook.
    const dark = ({i, k}) => (i + k & 1) === 0;
    const bare = new Set(this.places.filter(({spots}) => spots.filter(dark).length < 2));
    for (const spot of this.ground) spot.used = dark(spot) || spot.places.some(place => bare.has(place));
    this.next = 0;
    const names = new Map();
    for (const list of things.values()) for (const {mesh, wall} of list) {
      const name = (wall ? '# ' : '. ') + mesh.material.name;
      names.set(name, (names.get(name) ?? 0) + 1);
    }
    return {things: things.size, meshes: school.meshes.length, skipped, tiles: this.ground.length, used: this.ground.filter(({used}) => used).length,
      draws: Object.fromEntries(Object.entries(geometry.parts).map(([kind, list]) => [kind, list.length])), places: this.places.length,
      triangles: Object.fromEntries(Object.entries(geometry.faces).map(([kind, list]) => [kind, list.length / 3])),
      names: [...names].sort((a, b) => b[1] - a[1])};
  },
  // A slice of the work, so that the caller can report and nothing times out.
  work(milliseconds) {
    const until = performance.now() + milliseconds;
    let looks = 0;
    for (; this.next < this.ground.length && performance.now() < until; this.next++) {
      const spot = this.ground[this.next], sets = spot.places.map(place => this.seen.get(place));
      if (!spot.used) continue;
      for (const height of spot.i & 1 ? eyes.high : eyes.low) {
        const y = spot.floor + height;
        if (y > spot.top - .06) continue;
        const found = sets[0].map((value, i) => value && sets.every(set => set[i]) ? 1 : 0);
        this.eye.look(spot.i * tile, y, spot.k * tile, found);
        for (const set of sets) for (let i = 1; i < found.length; i++) if (found[i]) set[i] = 1;
        looks++;
      }
    }
    return {done: this.next, of: this.ground.length, looks, rounds: this.eye.rounds};
  },
  // A step aside opens a gap that no look went through: add what the places next
  // to this one see, those a player can step into.
  settle() {
    this.table = new Map();
    for (const place of this.places) {
      const list = this.eye.found();
      for (const next of new Set([place, ...place.spots.flatMap(({places}) => places)]))
        this.seen.get(next).forEach((seen, id) => { if (seen) list[id] = 1; });
      this.table.set(place, list);
    }
  },
  // Looks around from places the table was not made from.
  check(amount, seed = 1, table = this.table) {
    const ready = new Set(this.ground.slice(0, this.next)), random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const spots = this.ground.slice(0, this.next).filter(spot => spot.places.every(place => place.spots.every(other => ready.has(other))));
    const report = {looks: 0, clean: 0, lost: [], pixels: 0, worst: []};
    while (report.looks < amount && spots.length) {
      const spot = spots[Math.floor(random() * spots.length)];
      const x = (spot.i + random() * .5) * tile, z = (spot.k + random() * .5) * tile, y = spot.floor + .5 + random() * 2.1;
      if (y > spot.top - .1) continue;
      // Not behind a wall, and no closer to one than a player's eyes can be.
      const from = new Vector3(spot.i * tile, y, spot.k * tile), way = new Vector3(x, y, z).sub(from), metres = way.length();
      if (metres > .001 && this.hit(from, way.normalize(), metres + .15)) continue;
      from.set(x, y, z);
      if ([[1,0,0],[-1,0,0],[0,0,1],[0,0,-1],[0,1,0],[0,-1,0]].some(side => this.hit(from, way.set(...side), .15))) continue;
      const here = this.places.filter(place => place.x === Math.floor(x) && place.z === Math.floor(z) && y >= place.low && y <= place.high);
      if (!here.length) continue;
      const list = this.eye.found();
      for (const place of here) table.get(place).forEach((seen, id) => { if (seen) list[id] = 1; });
      const lost = this.eye.missing(x, y, z, list);
      report.looks++;
      if (!lost.size) report.clean++;
      for (const [id, pixels] of lost) report.lost.push({pixels, name: this.names[id - 1], at: [x, y, z].map(n => +n.toFixed(2))});
    }
    report.lost.sort((a, b) => b.pixels - a.pixels);
    report.pixels = report.lost.reduce((sum, {pixels}) => sum + pixels, 0);
    report.worst = report.lost.slice(0, 14);
    report.lost = report.lost.length;
    return report;
  },
  result() {
    return {geometry: school.map.geometry.sha256, keys: this.geometry.ids, places: this.places.map(place => {
      const found = this.table.get(place), list = [];
      for (let i = 1; i <= this.geometry.ids.length; i++) if (found[i]) list.push(i - 1);
      return {x: place.x, z: place.z, low: place.low, high: place.high, list};
    })};
  },
};
