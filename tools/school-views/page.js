// Runs inside the game page, see ../build-school-views.mjs. Finds where a player
// can stand, looks around from there with the graphics card and notes which
// things reach the picture.
import {Box3, Matrix4, Vector3} from 'three';
import {createArenaRaycast} from '../../hunt-arena.js';
import {hardwareMaterials, propProfiles} from '../../school-props.js';
import {beyond, squares, viewKey} from '../../school-views.js';

const tile = .5, down = new Vector3(0, -1, 0), up = new Vector3(0, 1, 0);
const eyes = {low: [.5, 1.9], high: [1.2, 2.6]}, lowEye = .3, highEye = 2.8;
// Only the building itself hides things: not what moves or lets light through.
// The leaf of a door does while the door is shut, so a place gets two lists.
const loose = /locker|cabinet|glass|glaz|glaze|стекл|глазур|curtain|blind|жалюзи/i;
function isSolid({material}) {
  const name = material.name ?? '';
  return !material.transparent && !material.alphaTest && !material.alphaMap && material.depthWrite && material.depthTest &&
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
    things.get(key).push({mesh, hinge, geometry: mesh.geometry, copies: mesh.isInstancedMesh ? mesh.instanceMatrix.array.slice() : null, wall: !hinge && isSolid(mesh), leaf: Boolean(hinge) && isSolid(mesh)});
  }
  school = {things, skipped, meshes: [...meshes], doors: new Map(doors), map};
};

// Doors count wherever they may swing to: the box around the leaf in every pose.
const boxFaces = [0,1,3, 0,3,2, 4,6,7, 4,7,5, 0,4,5, 0,5,1, 2,3,7, 2,7,6, 0,2,6, 0,6,4, 1,5,7, 1,7,3];
function swept({mesh, hinge, geometry}) {
  const bounds = new Box3(), point = new Vector3(), local = new Matrix4(), turn = new Matrix4(), shut = new Matrix4();
  const {index, attributes: {position}} = geometry, used = new Set();
  for (let i = 0; i < index.count; i++) used.add(index.getX(i));
  hinge.updateWorldMatrix(true, false);
  mesh.updateWorldMatrix(true, false);
  local.copy(hinge.matrixWorld).invert().multiply(mesh.matrixWorld);
  const rest = hinge.matrixWorld.clone().multiply(new Matrix4().makeRotationY(-hinge.rotation.y));
  shut.copy(rest).multiply(local);
  const points = [...used].map(i => new Vector3().fromBufferAttribute(position, i).applyMatrix4(local));
  for (let angle = -95; angle <= 95; angle += 9.5) {
    turn.copy(rest).multiply(new Matrix4().makeRotationY(angle * Math.PI / 180));
    for (const p of points) bounds.expandByPoint(point.copy(p).applyMatrix4(turn));
  }
  const {min, max} = bounds, corners = [];
  for (let i = 0; i < 8; i++) corners.push(i & 4 ? max.x : min.x, i & 2 ? max.y : min.y, i & 1 ? max.z : min.z);
  return {corners, faces: boxFaces, shut};
}

function buildGeometry(things) {
  const ids = [...things.keys()], positions = [], owners = [], faces = {wall: [], both: [], leaf: [], rest: []}, parts = {wall: [], both: [], leaf: [], rest: []};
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
      const {mesh, hinge, wall, leaf, geometry, copies: matrices} = thing;
      const id = order + 1;
      if (hinge) {
        const {corners, faces, shut} = swept(thing);
        add(id, 'rest', corners, faces);
        if (leaf) {
          const {index, attributes: {position}} = geometry, own = [];
          for (let i = 0; i < position.count; i++) own.push(...point.fromBufferAttribute(position, i).applyMatrix4(shut).toArray());
          add(id, 'leaf', own, index.array);
        }
        continue;
      }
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
  // The eye reaches across the whole map: houses beyond the street are in the picture too.
  const all = new Box3();
  for (const list of Object.values(parts)) for (const {bounds} of list) all.union(bounds);
  return {ids, positions: new Float32Array(positions), owners: new Uint32Array(owners), faces, parts, reach: all.getSize(point).length() + 1};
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
  for (const kind of ['wall', 'both', 'leaf', 'rest']) {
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
  const near = .04, far = geometry.reach, a = (far + near) / (near - far), b = 2 * far * near / (near - far);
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
    missing(x, y, z, list, shut) {
      const all = new Uint8Array(1024 * 4), lost = new Map(), raw = new Uint8Array(width * height * 4);
      this.look(x, y, z, all, {shut});
      const count = () => {
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, raw);
        for (let i = 0; i < raw.length; i += 4) {
          const id = raw[i] + raw[i + 1] * 256;
          if (id && !list[id]) lost.set(id, (lost.get(id) ?? 0) + 1);
        }
      };
      if (!all.some((seen, id) => seen && !list[id])) return lost;
      this.look(x, y, z, new Uint8Array(1024 * 4), {shut, rest: false});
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
    look(x, y, z, found, {rest = true, shut = false} = {}) {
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
      draw(shut ? ['wall', 'both', 'leaf'] : ['wall', 'both'], x, y, z);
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

// The same look, made for tens of thousands of places. One picture answers for
// open and for shut doors, the list of what was found stays in the card, and far
// away only triangles worth a part of a pixel are drawn. `check` below looks
// with the plain eye above, so neither can hide the mistakes of the other.
const always = 12, worth = .12, slots = 4;
function sortWalls(geometry, kind) {
  const {positions, owners} = geometry, list = geometry.faces[kind], count = list.length / 3, area = new Float32Array(count), cell = new Float64Array(count);
  const at = (t, k, axis) => positions[list[t * 3 + k] * 3 + axis];
  for (let t = 0; t < count; t++) {
    const [ux, uy, uz, vx, vy, vz] = [1, 2].flatMap(k => [0, 1, 2].map(axis => at(t, k, axis) - at(t, 0, axis)));
    area[t] = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    const [x, y, z] = [0, 1, 2].map(axis => (at(t, 0, axis) + at(t, 1, axis) + at(t, 2, axis)) / 3);
    cell[t] = (Math.floor(x / 6) + 200) * 1e6 + (Math.floor(z / 6) + 200) * 100 + Math.floor(y / 3.6) + 10;
  }
  // The largest triangles of every thing in a cell come first and are never left out.
  const order = Uint32Array.from({length: count}, (_, t) => t).sort((a, b) => cell[a] - cell[b] || area[b] - area[a]);
  const index = new Uint32Array(list.length), chunks = [];
  let put = 0;
  for (let from = 0; from < count;) {
    let to = from;
    while (to < count && cell[order[to]] === cell[order[from]]) to++;
    const own = order.subarray(from, to), had = new Map(), first = [], rest = [];
    for (const t of own) { const owner = owners[list[t * 3]], n = had.get(owner) ?? 0; had.set(owner, n + 1); (n < always ? first : rest).push(t); }
    const box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], start = put;
    for (const t of [...first, ...rest]) for (let k = 0; k < 3; k++) {
      index[put++] = list[t * 3 + k];
      for (let axis = 0; axis < 3; axis++) { box[axis] = Math.min(box[axis], at(t, k, axis)); box[axis + 3] = Math.max(box[axis + 3], at(t, k, axis)); }
    }
    chunks.push({start, first: first.length, areas: Float32Array.from(rest, t => area[t]), box});
    from = to;
  }
  return {index, chunks};
}

function createSearch(geometry, size) {
  const gl = document.createElement('canvas').getContext('webgl2', {antialias: false, powerPreference: 'high-performance'}), multi = gl.getExtension('WEBGL_multi_draw');
  const link = (vertex, fragment) => {
    const program = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, '#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D;\n' + text); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    return Object.assign(program, {at: name => gl.getUniformLocation(program, name)});
  };
  const list = 'vec4 listed(int id) { return texelFetch(known, ivec2(id & 63, id >> 6), 0); }';
  const paint = link(`layout(location=0) in vec3 position; layout(location=1) in uint owner; uniform mat4 view; out float id;
    void main() { id = float(owner); gl_Position = view * vec4(position, 1.); }`,
  `in float id; out vec4 color;
    void main() { float n = floor(id + .5), high = floor(n / 256.); color = vec4(n - high * 256., high, 0., 255.) / 255.; }`);
  // What is not a wall comes 1.5 cm closer: a notice must not sink into its wall.
  const hang = link(`layout(location=0) in vec3 position; layout(location=1) in uint owner; uniform mat4 view; uniform vec3 eye; uniform sampler2D known; out float id; out float open;
    ${list}
    void main() {
      vec4 had = listed(int(owner));
      vec3 away = position - eye;
      id = float(owner); open = had.r;
      gl_Position = had.r > .5 && had.g > .5 ? vec4(2., 2., 2., 1.) : view * vec4(eye + away * (1. - .015 / max(length(away), .05)), 1.);
    }`, `in float id; in float open; uniform sampler2D leaves; out vec4 color;
    void main() {
      bool behind = texelFetch(leaves, ivec2(gl_FragCoord.xy), 0).r < gl_FragCoord.z;
      if (behind && open > .5) discard;
      float n = floor(id + .5), high = floor(n / 256.);
      color = vec4(n - high * 256., high, behind ? 255. : 0., 255.) / 255.;
    }`);
  // Every 8 × 8 pixels: one thing the list lacks, and whether no shut door stands before it.
  const reduce = link(`void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }`,
  `uniform sampler2D picture, known, walls, leaves; uniform bool hanging; out vec4 color;
    ${list}
    void main() {
      ivec2 corner = ivec2(gl_FragCoord.xy) * 8;
      ivec3 last = ivec3(0);
      vec4 had = vec4(1.), found = vec4(0.);
      for (int i = 0; i < 64; i++) {
        ivec2 at = corner + ivec2(i & 7, i >> 3);
        ivec3 word = ivec3(texelFetch(picture, at, 0).rgb * 255. + .5);
        if (word != last) { last = word; had = word.r + word.g == 0 ? vec4(1.) : listed(word.r | word.g << 8); }
        if (had.r > .5 && had.g > .5) continue;
        bool clear = hanging ? word.b == 0 : texelFetch(leaves, at, 0).r >= texelFetch(walls, at, 0).r;
        if (had.r < .5 || clear) { found = vec4(word.rg, clear ? 255 : 0, 255) / 255.; if (clear) break; }
      }
      color = found;
    }`);
  const note = link(`uniform sampler2D found; out float clear;
    void main() {
      int width = textureSize(found, 0).x;
      ivec4 word = ivec4(texelFetch(found, ivec2(gl_VertexID % width, gl_VertexID / width), 0) * 255. + .5);
      int id = word.r | word.g << 8;
      clear = float(word.b) / 255.;
      gl_PointSize = 1.;
      gl_Position = id == 0 ? vec4(2., 2., 2., 1.) : vec4((float(id & 63) + .5) / 32. - 1., (float(id >> 6) + .5) / 32. - 1., 0., 1.);
    }`, `in float clear; out vec4 color; void main() { color = vec4(1., clear, 0., 1.); }`);

  const place = gl.createBuffer(), owner = gl.createBuffer(), blank = gl.createVertexArray();
  gl.bindBuffer(gl.ARRAY_BUFFER, place); gl.bufferData(gl.ARRAY_BUFFER, geometry.positions, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, owner); gl.bufferData(gl.ARRAY_BUFFER, geometry.owners, gl.STATIC_DRAW);
  const indexed = index => {
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, place); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, owner); gl.enableVertexAttribArray(1); gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_INT, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return array;
  };
  const solid = ['wall', 'both'].map(kind => { const {index, chunks} = sortWalls(geometry, kind); return {array: indexed(index), chunks, cull: kind === 'wall', starts: new Int32Array(chunks.length), counts: new Int32Array(chunks.length)}; });
  const small = ['leaf', 'rest'].map(kind => { const parts = geometry.parts[kind].map(({id, start, count, bounds: {min, max}}) => ({id, start, count, box: [min.x, min.y, min.z, max.x, max.y, max.z]})); return {array: indexed(new Uint32Array(geometry.faces[kind])), parts, starts: new Int32Array(parts.length), counts: new Int32Array(parts.length)}; });
  const [leaves, rest] = small;

  const width = size * 3, height = size * 2;
  const texture = (format, w, h) => {
    const made = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, made); gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return made;
  };
  const target = (color, depth) => {
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    if (color) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
    if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
    if (!color) { gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); }
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw Error('A picture of the search cannot be drawn to');
    return frame;
  };
  const wallDepth = texture(gl.DEPTH_COMPONENT32F, width, height), leafDepth = texture(gl.DEPTH_COMPONENT32F, width, height);
  const wallPicture = texture(gl.RGBA8, width, height), restPicture = texture(gl.RGBA8, width, height), little = texture(gl.RGBA8, width / 8, height / 8);
  const wallFrame = target(wallPicture, wallDepth), restFrame = target(restPicture, wallDepth), leafFrame = target(null, leafDepth), littleFrame = target(little);
  const ring = Array.from({length: slots}, () => {
    const color = texture(gl.RGBA8, 64, 64), slot = {color, frame: target(color), buffer: gl.createBuffer(), bytes: new Uint8Array(64 * 64 * 4)};
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.buffer); gl.bufferData(gl.PIXEL_PACK_BUFFER, slot.bytes.length, gl.STREAM_READ); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    return slot;
  });
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.clearColor(0, 0, 0, 0); gl.cullFace(gl.BACK); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE);
  const units = {picture: 0, known: 1, walls: 2, leaves: 3, found: 0};
  for (const [program, names] of [[hang, ['known', 'leaves']], [reduce, ['picture', 'known', 'walls', 'leaves']], [note, ['found']]]) { gl.useProgram(program); for (const name of names) gl.uniform1i(program.at(name), units[name]); }
  const bind = (unit, made) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, made); };
  const paintView = paint.at('view'), hangView = hang.at('view'), hangEye = hang.at('eye'), hanging = reduce.at('hanging');

  const near = .04, far = geometry.reach, a = (far + near) / (near - far), b = 2 * far * near / (near - far), dot = (v, x, y, z) => v[0] * x + v[1] * y + v[2] * z;
  const sides = [[0,0,-1, 0,1,0], [0,0,1, 0,1,0], [1,0,0, 0,1,0], [-1,0,0, 0,1,0], [0,1,0, 0,0,1], [0,-1,0, 0,0,-1]].map(([x,y,z, ux,uy,uz]) => ({f: [x, y, z], u: [ux, uy, uz], r: [y * uz - z * uy, z * ux - x * uz, x * uy - y * ux], m: new Float32Array(16)}));
  const inView = (box, {f, u, r}, x, y, z) => {
    const cx = (box[0] + box[3]) / 2 - x, cy = (box[1] + box[4]) / 2 - y, cz = (box[2] + box[5]) / 2 - z, hx = (box[3] - box[0]) / 2 + .02, hy = (box[4] - box[1]) / 2 + .02, hz = (box[5] - box[2]) / 2 + .02;
    for (const [v, sign] of [[u, 1], [u, -1], [r, 1], [r, -1]]) { const nx = f[0] + sign * v[0], ny = f[1] + sign * v[1], nz = f[2] + sign * v[2]; if (nx * cx + ny * cy + nz * cz + Math.abs(nx) * hx + Math.abs(ny) * hy + Math.abs(nz) * hz < 0) return false; }
    return true;
  };
  const drawAll = (at, {array, starts, counts}, fill) => {
    gl.bindVertexArray(array);
    sides.forEach((side, i) => {
      const n = fill(side);
      if (!n) return;
      gl.viewport(i % 3 * size, Math.floor(i / 3) * size, size, size);
      gl.uniformMatrix4fv(at, false, side.m);
      multi.multiDrawElementsWEBGL(gl.TRIANGLES, counts, 0, gl.UNSIGNED_INT, starts, 0, n);
    });
  };
  // Triangles worth drawing from here: all close by, only the larger ones further away.
  const enough = (chunk, x, y, z) => {
    const {box, areas, first} = chunk, dx = Math.max(box[0] - x, 0, x - box[3]), dy = Math.max(box[1] - y, 0, y - box[4]), dz = Math.max(box[2] - z, 0, z - box[5]);
    const least = worth * 4 * (dx * dx + dy * dy + dz * dz) / size / size;
    let low = 0, high = areas.length;
    while (low < high) { const middle = low + high >> 1; if (areas[middle] >= least) low = middle + 1; else high = middle; }
    chunk.now = (first + low) * 3;
  };
  const learn = (picture, slot, isRest) => {
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(blank);
    gl.useProgram(reduce);
    gl.uniform1i(hanging, isRest);
    bind(0, picture); bind(1, slot.color); bind(2, wallDepth); bind(3, leafDepth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, littleFrame);
    gl.viewport(0, 0, width / 8, height / 8);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.useProgram(note);
    bind(1, null); bind(2, null); bind(0, little);
    gl.bindFramebuffer(gl.FRAMEBUFFER, slot.frame);
    gl.viewport(0, 0, 64, 64);
    gl.enable(gl.BLEND);
    gl.drawArrays(gl.POINTS, 0, width * height / 64);
    gl.disable(gl.BLEND);
    bind(0, null);
    gl.enable(gl.DEPTH_TEST);
  };
  const channel = new MessageChannel(), waiting = [];
  channel.port1.onmessage = () => waiting.shift()();
  const tick = () => new Promise(done => { waiting.push(done); channel.port2.postMessage(0); });
  let turn = 0, sent = 0, busy = true;
  const finish = async slot => {
    if (!slot.sync) return;
    for (;;) { const status = gl.clientWaitSync(slot.sync, 0, 0); if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) break; await tick(); }
    gl.deleteSync(slot.sync);
    slot.sync = null;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.buffer); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, slot.bytes); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    // Where much is still new, one round after the other brings more of it.
    busy = slot.done(slot.bytes) > 5;
  };
  return {
    get triangles() { return sent; },
    // `had`: four bytes a thing, the first for open doors, the second for shut ones.
    // `done` gets the same list, longer, and says how much of it was new.
    async look(x, y, z, had, done) {
      const slot = ring[turn++ % slots];
      await finish(slot);
      const rounds = busy ? [6, 7] : [3, 3];
      for (const {f, u, r, m} of sides) m.set([r[0], u[0], -a * f[0], f[0], r[1], u[1], -a * f[1], f[1], r[2], u[2], -a * f[2], f[2], -dot(r, x, y, z), -dot(u, x, y, z), a * dot(f, x, y, z) + b, -dot(f, x, y, z)]);
      bind(1, slot.color);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, had);
      gl.depthMask(true);
      gl.useProgram(paint);
      bind(2, null); bind(3, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, leafFrame);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      drawAll(paintView, leaves, side => { let n = 0; for (const {start, count, box} of leaves.parts) if (inView(box, side, x, y, z)) { leaves.starts[n] = start * 4; leaves.counts[n++] = count; } return n; });
      gl.bindFramebuffer(gl.FRAMEBUFFER, wallFrame);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      for (const kind of solid) {
        for (const chunk of kind.chunks) enough(chunk, x, y, z);
        if (kind.cull) gl.enable(gl.CULL_FACE); else gl.disable(gl.CULL_FACE);
        drawAll(paintView, kind, side => { let n = 0; for (const {start, now, box} of kind.chunks) if (inView(box, side, x, y, z)) { kind.starts[n] = start * 4; kind.counts[n++] = now; sent += now / 3; } return n; });
      }
      gl.disable(gl.CULL_FACE);
      for (let i = 0; i < rounds[0]; i++) learn(wallPicture, slot, false);
      // Things that hide nothing cover each other: take away the ones found and look again.
      const open = rest.parts.filter(({id}) => !had[id * 4] || !had[id * 4 + 1]);
      if (open.length) for (let i = 0; i < rounds[1]; i++) {
        gl.useProgram(hang);
        gl.uniform3f(hangEye, x, y, z);
        gl.depthMask(false);
        bind(1, slot.color); bind(3, leafDepth);
        gl.bindFramebuffer(gl.FRAMEBUFFER, restFrame);
        gl.clear(gl.COLOR_BUFFER_BIT);
        drawAll(hangView, rest, side => { let n = 0; for (const {start, count, box} of open) if (inView(box, side, x, y, z)) { rest.starts[n] = start * 4; rest.counts[n++] = count; } return n; });
        learn(restPicture, slot, true);
        if (!i) learn(restPicture, slot, true);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, slot.frame);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.buffer);
      gl.readPixels(0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      slot.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      slot.done = done;
      gl.flush();
    },
    async settle() { for (const slot of ring) await finish(slot); const error = gl.getError(); if (error) throw Error('The search failed: ' + error); },
  };
}

const inYard = (x, z) => x > -12 && x < 153 && z > -12 && z < 109;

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
    // The yard under the open sky has its own squares; here it only leads to the next roof.
    const ceiling = hit(from.set(i * tile, floor + .3, k * tile), up, 16)?.distance;
    if (ceiling === undefined && !inYard(i * tile, k * tile)) return;
    const spot = {i, k, floor, top: floor + .3 + ceiling, sky: ceiling === undefined};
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
  return {ground: queue.filter(({sky}) => !sky), hit};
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

// The air above the heads: squares of four metres, wherever a room is high enough.
function makeUpper(ground, random) {
  const places = new Map();
  for (const spot of ground) {
    if (spot.top - spot.floor < highEye + .5) continue;
    const x = Math.floor(spot.i * tile / squares[1]), z = Math.floor(spot.k * tile / squares[1]), name = x + ',' + z;
    const place = places.get(name) ?? places.set(name, {kind: 1, x, z, low: 99, high: -99, spots: []}).get(name);
    place.low = Math.min(place.low, spot.floor + highEye - .1);
    place.high = Math.max(place.high, spot.top);
    place.spots.push(spot);
  }
  return [...places.values()].map(place => {
    const {spots} = place;
    return {...place, looks: Array.from({length: 12}, () => {
      const {i, k, floor, top} = spots[Math.floor(random() * spots.length)], low = floor + highEye - .1;
      return [(i + (random() - .5) * .8) * tile, low + random() * (top - .15 - low), (k + (random() - .5) * .8) * tile];
    })};
  });
}

// The street: squares of twelve metres, for walkers and for those above them.
const street = {x: [-60, 204], z: [-60, 168], layers: [[-2, 3.5], [3.5, 30]]};
function openPoint(hit, random, [low, high], x, z) {
  const at = new Vector3(x + random() * squares[2], low + random() * (high - low), z + random() * squares[2]), way = new Vector3();
  if (hit(at, up, 120) || !hit(at, down, 120)) return null;
  if ([[1,0,0],[-1,0,0],[0,0,1],[0,0,-1],[0,-1,0]].some(side => hit(at, way.set(...side), .15))) return null;
  return at.toArray();
}
function makeStreet(hit, random) {
  const places = [];
  for (let x = street.x[0]; x < street.x[1]; x += squares[2]) for (let z = street.z[0]; z < street.z[1]; z += squares[2]) for (const layer of street.layers) {
    const looks = Array.from({length: 40}, () => openPoint(hit, random, layer, x, z)).filter(Boolean).slice(0, 10);
    if (looks.length) places.push({kind: 2, x: x / squares[2], z: z / squares[2], low: layer[0], high: layer[1], looks});
  }
  return places;
}

window.schoolViews = {
  makeEye(size) { return createEye(this.geometry, size); },
  makeSearch(size) { return createSearch(this.geometry, size); },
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
    let seed = 5;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const floors = makePlaces(this.ground), wide = [...makeUpper(this.ground, random), ...makeStreet(this.hit, random)];
    this.places = [...floors, ...wide];
    this.seen = new Map(this.places.map(place => [place, this.eye.found()]));
    this.seenShut = new Map(this.places.map(place => [place, this.eye.found()]));
    for (const place of floors) for (const spot of place.spots) (spot.places ??= []).push(place);
    // Every second tile, like the dark squares of a chessboard; all of them in a nook.
    const dark = ({i, k}) => (i + k & 1) === 0;
    const bare = new Set(floors.filter(({spots}) => spots.filter(dark).length < 2));
    for (const spot of this.ground) spot.used = dark(spot) || spot.places.some(place => bare.has(place));
    this.jobs = [...this.ground.filter(({used}) => used).flatMap(spot => (spot.i & 1 ? eyes.high : eyes.low).filter(height => spot.floor + height <= spot.top - .06)
      .map(height => ({at: [spot.i * tile, spot.floor + height, spot.k * tile], places: spot.places}))),
      ...wide.flatMap(place => place.looks.map(at => ({at, places: [place]})))];
    this.next = 0;
    // Then once more from anywhere: gaps open between two places of the plan.
    const planned = this.jobs.length, next = this.wander(random);
    for (let tries = 0; this.jobs.length < planned * 1.35 && tries < planned * 8; tries++) { const found = next(); if (found) this.jobs.push(found); }
    const names = new Map();
    for (const list of things.values()) for (const {mesh, wall} of list) {
      const name = (wall ? '# ' : '. ') + mesh.material.name;
      names.set(name, (names.get(name) ?? 0) + 1);
    }
    return {things: things.size, meshes: school.meshes.length, skipped, tiles: this.ground.length, jobs: this.jobs.length, kinds: [0, 1, 2].map(kind => this.places.filter(place => (place.kind ?? 0) === kind).length),
      draws: Object.fromEntries(Object.entries(geometry.parts).map(([kind, list]) => [kind, list.length])), places: this.places.length,
      triangles: Object.fromEntries(Object.entries(geometry.faces).map(([kind, list]) => [kind, list.length / 3])),
      names: [...names].sort((a, b) => b[1] - a[1])};
  },
  // A slice of the work, so that the caller can report and nothing times out.
  async work(milliseconds) {
    const until = performance.now() + milliseconds, had = new Uint8Array(64 * 64 * 4);
    this.search ??= createSearch(this.geometry, 512);
    for (; this.next < this.jobs.length && performance.now() < until; this.next++) {
      const {at, places} = this.jobs[this.next], [open, shut] = [this.seen, this.seenShut].map(seen => places.map(place => seen.get(place)));
      // What every place of this spot has already is not looked for again.
      for (let i = 1; i <= this.geometry.ids.length; i++) {
        had[i * 4] = open.every(set => set[i]) ? 255 : 0;
        had[i * 4 + 1] = shut.every(set => set[i]) ? 255 : 0;
      }
      await this.search.look(...at, had, bytes => {
        let fresh = 0;
        for (let i = 1; i <= this.geometry.ids.length; i++) [open, shut].forEach((sets, k) => {
          if (bytes[i * 4 + k]) for (const set of sets) if (!set[i]) { set[i] = 1; fresh++; }
        });
        return fresh / places.length;
      });
    }
    await this.search.settle();
    return {done: this.next, of: this.jobs.length, triangles: this.search.triangles / this.next};
  },
  // A step aside opens a gap that no look went through: add what the places next
  // to this one see, those a player can step into.
  settle() {
    const wide = new Map(), name = ({kind, x, z, low}) => kind + ',' + x + ',' + z + ',' + (kind === 2 ? low : '');
    for (const place of this.places) if (place.kind) wide.set(name(place), place);
    const around = place => place.kind ? [-1, 0, 1].flatMap(dx => [-1, 0, 1].map(dz => wide.get(name({...place, x: place.x + dx, z: place.z + dz})))).filter(Boolean)
      : new Set([place, ...place.spots.flatMap(({places}) => places)]);
    [this.table, this.tableShut] = [this.seen, this.seenShut].map(seen => new Map(this.places.map(place => {
      const list = this.eye.found();
      for (const next of around(place)) seen.get(next).forEach((seen, id) => { if (seen) list[id] = 1; });
      return [place, list];
    })));
    // Further away the street has one list for all.
    const rest = {kind: 2, x: beyond, z: beyond, low: -50, high: 500};
    for (const table of [this.table, this.tableShut]) {
      const list = this.eye.found();
      for (const place of this.places) if (place.kind === 2 && place !== rest) table.get(place).forEach((seen, id) => { if (seen) list[id] = 1; });
      table.set(rest, list);
    }
    this.places.push(rest);
  },
  // Anywhere an eye can be, between the places of the plan as well.
  wander(random) {
    const wide = [1, 2].map(kind => this.places.filter(place => place.kind === kind && place.looks)), cells = new Map();
    for (const place of this.places) { const name = (place.kind ?? 0) + ',' + place.x + ',' + place.z; cells.has(name) ? cells.get(name).push(place) : cells.set(name, [place]); }
    const near = (kind, x, y, z) => (cells.get(kind + ',' + Math.floor(x / squares[kind]) + ',' + Math.floor(z / squares[kind])) ?? []).filter(place => y >= place.low && y <= place.high);
    const way = new Vector3(), from = new Vector3();
    const onFloor = () => {
      const spot = this.ground[Math.floor(random() * this.ground.length)];
      const x = (spot.i + random() * .5) * tile, z = (spot.k + random() * .5) * tile, y = spot.floor + .5 + random() * 2.1;
      if (y > spot.top - .1) return null;
      // Not behind a wall, and no closer to one than a player's eyes can be.
      from.set(spot.i * tile, y, spot.k * tile);
      const metres = way.set(x, y, z).sub(from).length();
      return metres > .001 && this.hit(from, way.normalize(), metres + .15) ? null : [x, y, z];
    };
    const above = () => {
      const {spots} = wide[0][Math.floor(random() * wide[0].length)], {i, k, floor, top} = spots[Math.floor(random() * spots.length)];
      return [(i + random() * .4) * tile, floor + highEye + random() * (top - floor - highEye - .15), (k + random() * .4) * tile];
    };
    const outside = () => { const {x, z, low, high} = wide[1][Math.floor(random() * wide[1].length)]; return openPoint(this.hit, random, [low, high], x * squares[2], z * squares[2]); };
    return () => {
      const roll = Math.floor(random() * 10), kind = roll < 7 || !wide[0].length ? 0 : roll < 8 ? 1 : wide[1].length ? 2 : 0, point = [onFloor, above, outside][kind]();
      if (!point) return null;
      const [x, y, z] = point;
      from.set(x, y, z);
      if ([[1,0,0],[-1,0,0],[0,0,1],[0,0,-1],[0,1,0],[0,-1,0]].some(side => this.hit(from, way.set(...side), .15))) return null;
      const places = near(kind, x, y, z);
      return places.length ? {at: point, places, kind} : null;
    };
  },
  // Looks around from places the table was not made from.
  check(amount, seed = 1, shut = false) {
    const table = shut ? this.tableShut : this.table, random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const report = {looks: 0, clean: 0, lost: [], pixels: 0, worst: []}, next = this.wander(random);
    for (let tries = 0; report.looks < amount && tries < amount * 40; tries++) {
      const found = next();
      if (!found) continue;
      const {at: [x, y, z], places: here, kind} = found;
      const list = this.eye.found();
      for (const place of here) table.get(place).forEach((seen, id) => { if (seen) list[id] = 1; });
      const lost = this.eye.missing(x, y, z, list, shut);
      report.looks++;
      if (!lost.size) report.clean++;
      for (const [id, pixels] of lost) report.lost.push({pixels, kind, name: this.names[id - 1], at: [x, y, z].map(n => +n.toFixed(2))});
    }
    report.lost.sort((a, b) => b.pixels - a.pixels);
    report.pixels = report.lost.reduce((sum, {pixels}) => sum + pixels, 0);
    report.worst = report.lost.slice(0, 14);
    report.lost = report.lost.length;
    return report;
  },
  // The lists as bits, two rows a place, doors open and shut. As numbers they are
  // a hundred megabytes and more, and the page falls over them.
  result() {
    const row = Math.ceil(this.geometry.ids.length / 8), bits = new Uint8Array(row * 2 * this.places.length);
    const places = this.places.map((place, n) => {
      const counts = [this.table, this.tableShut].map((table, k) => {
        const found = table.get(place), at = (n * 2 + k) * row;
        let count = 0;
        for (let i = 1; i <= this.geometry.ids.length; i++) if (found[i]) { bits[at + (i - 1 >> 3)] |= 1 << (i - 1 & 7); count++; }
        return count;
      });
      return {kind: place.kind ?? 0, x: place.x, z: place.z, low: place.low, high: place.high, counts};
    });
    let text = '';
    for (let i = 0; i < bits.length; i += 24576) text += btoa(String.fromCharCode(...bits.subarray(i, i + 24576)));
    return {geometry: school.map.geometry.sha256, keys: this.geometry.ids, places, row, bits: text};
  },
};
