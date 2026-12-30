// What of the school can be seen at all? The graphics card looks around from
// tens of thousands of places where a player's eye can be and writes the number
// of a triangle into every pixel. A triangle no pixel ever showed is not needed.
//
//   look(school, {seconds, cache})      see cull-map.mjs
//
// Places are chosen where new triangles still turn up. Half of them are plain
// random ones: they tell how much is still missing, in pixels of a million.
// Pictures never leave the card, only a short list of what was new in each does.
import {readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {chromium} from '@playwright/test';

import {dice} from './cull-grid.mjs';

// Bits of a triangle: its front and its back from inside the school, the same from the open air.
export const front = 1, back = 2, outside = 2;              // `outside`: how far the bits of the open air are moved

function page() {
  window.search = async ({side, seconds, slots, seed, weigh}) => {
    const get = async (name, Kind) => new Kind(await (await fetch(name)).arrayBuffer());
    const [soup, kinds, seen, eyes, tiles] = await Promise.all([get('soup', Float32Array), get('kinds', Uint8Array), get('seen', Uint8Array), get('eyes', Float32Array), get('tiles', Uint32Array)]);
    const gl = document.createElement('canvas').getContext('webgl2', {antialias: false, powerPreference: 'high-performance'});
    const multi = gl.getExtension('WEBGL_multi_draw'), first = gl.getExtension('WEBGL_provoking_vertex');
    first.provokingVertexWEBGL(first.FIRST_VERTEX_CONVENTION_WEBGL);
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
    const paint = link(`layout(location=0) in vec3 position; layout(location=1) in uint own; uniform mat4 view; flat out uint id;
      void main() { id = own; gl_Position = view * vec4(position, 1.); }`,
    `flat in uint id; out vec4 color;
      void main() { color = vec4(float(id & 255u), float(id >> 8u & 255u), float(id >> 16u & 255u), gl_FrontFacing ? 1. : 2.) / 255.; }`);
    // Every 8 × 8 pixels: one triangle the list lacks, and how many pixels belong to triangles never seen at all.
    const reduce = link(`void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }`,
    `uniform sampler2D picture, known; uniform ivec2 marks; out vec4 color;
      void main() {
        ivec2 corner = ivec2(gl_FragCoord.xy) * 8;
        uvec4 last = uvec4(0u), found = uvec4(0u);
        int holes = 0; bool hole = false;
        for (int i = 0; i < 64; i++) {
          uvec4 word = uvec4(texelFetch(picture, corner + ivec2(i & 7, i >> 3), 0) * 255. + .5);
          if (word != last) {
            last = word; hole = false;
            if (word.a > 0u) {
              int id = int(word.r | word.g << 8u | word.b << 16u) - 1;
              vec4 list = texelFetch(known, ivec2(id & 2047, id >> 11), 0);
              hole = list == vec4(0.);
              if (list[word.a == 1u ? marks.x : marks.y] < .5 && (hole || found.a == 0u)) found = word;
            }
          }
          if (hole) holes++;
        }
        color = vec4(found.r, found.g, found.b + (found.a > 1u ? 128u : 0u), holes) / 255.;
      }`);
    const note = link(`uniform sampler2D found; uniform ivec2 marks; flat out vec4 mark;
      void main() {
        int width = textureSize(found, 0).x;
        uvec4 word = uvec4(texelFetch(found, ivec2(gl_VertexID % width, gl_VertexID / width), 0) * 255. + .5);
        int id = int(word.r | word.g << 8u | (word.b & 127u) << 16u) - 1;
        mark = vec4(0.); mark[word.b > 127u ? marks.y : marks.x] = 1.;
        gl_PointSize = 1.;
        gl_Position = id < 0 ? vec4(2., 2., 2., 1.) : vec4((float(id & 2047) + .5) / 1024. - 1., (float(id >> 11) + .5) / 1024. - 1., 0., 1.);
      }`, `flat in vec4 mark; out vec4 color; void main() { color = mark; }`);

    // Weighing: how many pixels a triangle covers in a picture, added up and at most.
    const scatter = weigh && link(`uniform sampler2D picture;
      void main() {
        int width = textureSize(picture, 0).x;
        uvec4 word = uvec4(texelFetch(picture, ivec2(gl_VertexID % width, gl_VertexID / width), 0) * 255. + .5);
        int id = int(word.r | word.g << 8u | word.b << 16u) - 1;
        gl_PointSize = 1.;
        gl_Position = id < 0 ? vec4(2., 2., 2., 1.) : vec4((float(id & 2047) + .5) / 1024. - 1., (float(id >> 11) + .5) / 1024. - 1., 0., 1.);
      }`, `out vec4 color; void main() { color = vec4(1.); }`);
    const gather = weigh && link(`void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }`,
    `uniform sampler2D now; out vec4 color;
      void main() { float own = texelFetch(now, ivec2(gl_FragCoord.xy), 0).r; if (own < .5) discard; color = vec4(own, 1., 0., own); }`);

    // Corners are shared where they can be, yet the first corner of every triangle is its own: it carries the number.
    const tile = i => (Math.floor(soup[i * 9] / 6) + 200) * 1e6 + (Math.floor(soup[i * 9 + 2] / 6) + 200) * 100 + Math.floor(soup[i * 9 + 1] / 3.6) + 10;
    const build = wanted => {
      const list = [];
      for (let i = 0; i < kinds.length; i++) if (kinds[i] === wanted) list.push(i);
      const where = Float64Array.from(list, tile), order = Uint32Array.from(list.keys()).sort((a, b) => where[a] - where[b] || a - b);
      const positions = new Float32Array(list.length * 9), owners = new Uint32Array(list.length * 3), index = new Uint32Array(list.length * 3), parts = [];
      let last, corners = new Map(), used = 0;
      order.forEach((from, to) => {
        const i = list[from];
        if (where[from] !== last) { parts.push({start: to * 3, count: 0, box: [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]}); last = where[from]; corners = new Map(); }
        const part = parts[parts.length - 1], own = [0, 0, 0];
        part.count += 3;
        for (let k = 0; k < 3; k++) {
          const o = i * 9 + k * 3, x = soup[o], y = soup[o + 1], z = soup[o + 2], key = x + ' ' + y + ' ' + z;
          let at = corners.get(key);
          if (at === undefined) { corners.set(key, at = used++); positions[at * 3] = x; positions[at * 3 + 1] = y; positions[at * 3 + 2] = z; }
          own[k] = at;
          part.box[0] = Math.min(part.box[0], x); part.box[1] = Math.min(part.box[1], y); part.box[2] = Math.min(part.box[2], z);
          part.box[3] = Math.max(part.box[3], x); part.box[4] = Math.max(part.box[4], y); part.box[5] = Math.max(part.box[5], z);
        }
        let turn = own.findIndex(at => !owners[at]);
        if (turn < 0) { turn = 0; positions.copyWithin(used * 3, own[0] * 3, own[0] * 3 + 3); own[0] = used++; }
        owners[own[turn]] = i + 1;
        for (let k = 0; k < 3; k++) index[to * 3 + k] = own[(turn + k) % 3];
      });
      const array = gl.createVertexArray(); gl.bindVertexArray(array);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, positions.subarray(0, used * 3), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, owners.subarray(0, used), gl.STATIC_DRAW); gl.enableVertexAttribArray(1); gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_INT, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return {array, parts, starts: new Int32Array(parts.length), counts: new Int32Array(parts.length), triangles: list.length, corners: used};
    };
    // 0 walls from both sides, 1 walls with one side, 2 what moves, 3 glass and cut-out pictures.
    const kind = [0, 1, 2, 3].map(build), blank = gl.createVertexArray();

    const target = (width, height, depth, data = null, format = gl.RGBA8) => {
      const color = gl.createTexture(), frame = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, color); gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
      if (data) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0);
      if (depth) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      return {color, frame, width, height};
    };
    const width = side * 3, height = side * 2, depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT32F, width, height);
    const pictures = [target(width, height, depth), target(width, height, depth)], small = [width / 8, height / 8];
    // The list of what has been seen lives in the card: a point per triangle, a colour per bit.
    const marks = new Uint8Array(2048 * 2048 * 4);
    const pack = () => { for (let i = 0; i < seen.length; i++) for (let k = 0; k < 4; k++) marks[i * 4 + k] = seen[i] >> k & 1 ? 255 : 0; };
    pack();
    const known = target(2048, 2048, null, marks), ring = [];
    const count = () => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, known.frame);
      gl.readPixels(0, 0, 2048, 2048, gl.RGBA, gl.UNSIGNED_BYTE, marks);
      let sum = 0;
      for (let i = 0; i < seen.length; i++) { const o = i * 4; seen[i] = marks[o] >> 7 | marks[o + 1] >> 7 << 1 | marks[o + 2] >> 7 << 2 | marks[o + 3] >> 7 << 3; if (seen[i]) sum++; }
      return sum;
    };
    for (let i = 0; i < slots; i++) {
      const slot = {lists: [0, 1].map(() => target(...small, null)), buffers: [0, 1].map(() => gl.createBuffer()), bytes: new Uint8Array(small[0] * small[1] * 4)};
      for (const buffer of slot.buffers) { gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer); gl.bufferData(gl.PIXEL_PACK_BUFFER, slot.bytes.length, gl.STREAM_READ); }
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      ring.push(slot);
    }
    const again = target(...small, null);
    const floats = weigh && gl.getExtension('EXT_color_buffer_float') && gl.getExtension('EXT_float_blend');
    if (weigh && !floats) throw Error('This card cannot add up in float pictures');
    const now = weigh && target(2048, 2048, null, null, gl.R32F), sums = weigh && target(2048, 2048, null, null, gl.RGBA32F);
    if (weigh) { gl.bindFramebuffer(gl.FRAMEBUFFER, sums.frame); gl.clear(gl.COLOR_BUFFER_BIT); }
    const measure = () => {
      gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND);
      gl.bindVertexArray(blank); gl.activeTexture(gl.TEXTURE0);
      gl.useProgram(scatter);
      gl.bindFramebuffer(gl.FRAMEBUFFER, now.frame);
      gl.viewport(0, 0, 2048, 2048);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.blendEquation(gl.FUNC_ADD);
      for (const {color} of pictures) { gl.bindTexture(gl.TEXTURE_2D, color); gl.drawArrays(gl.POINTS, 0, width * height); }
      gl.useProgram(gather);
      gl.bindFramebuffer(gl.FRAMEBUFFER, sums.frame);
      gl.bindTexture(gl.TEXTURE_2D, now.color);
      gl.blendEquationSeparate(gl.FUNC_ADD, gl.MAX);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.blendEquation(gl.MAX);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST);
    };
    gl.depthFunc(gl.LEQUAL); gl.clearColor(0, 0, 0, 0); gl.cullFace(gl.BACK); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE);
    const viewAt = paint.at('view'), reduceMarks = reduce.at('marks'), noteMarks = note.at('marks');
    gl.useProgram(reduce); gl.uniform1i(reduce.at('picture'), 0); gl.uniform1i(reduce.at('known'), 1);
    gl.useProgram(note); gl.uniform1i(note.at('found'), 0);

    const near = .04, far = 900, a = (far + near) / (near - far), b = 2 * far * near / (near - far), dot = (v, x, y, z) => v[0] * x + v[1] * y + v[2] * z;
    const sides = [[0,0,-1, 0,1,0], [0,0,1, 0,1,0], [1,0,0, 0,1,0], [-1,0,0, 0,1,0], [0,1,0, 0,0,1], [0,-1,0, 0,0,-1]];
    const turned = (angle, [x, y, z]) => [x * Math.cos(angle) + z * Math.sin(angle), y, z * Math.cos(angle) - x * Math.sin(angle)];
    const inView = (box, f, u, r, x, y, z) => {
      const cx = (box[0] + box[3]) / 2 - x, cy = (box[1] + box[4]) / 2 - y, cz = (box[2] + box[5]) / 2 - z, hx = (box[3] - box[0]) / 2 + .02, hy = (box[4] - box[1]) / 2 + .02, hz = (box[5] - box[2]) / 2 + .02;
      for (const [v, sign] of [[u, 1], [u, -1], [r, 1], [r, -1]]) { const nx = f[0] + sign * v[0], ny = f[1] + sign * v[1], nz = f[2] + sign * v[2]; if (nx * cx + ny * cy + nz * cz + Math.abs(nx) * hx + Math.abs(ny) * hy + Math.abs(nz) * hz < 0) return false; }
      return true;
    };
    let state = seed * 7919 + 1;
    const random = () => (state = state * 16807 % 2147483647) / 2147483647;
    const draw = ({array, parts, starts, counts}, views, x, y, z) => {
      gl.bindVertexArray(array);
      views.forEach(({f, u, r, m}, i) => {
        let n = 0;
        for (const {start, count, box} of parts) if (inView(box, f, u, r, x, y, z)) { starts[n] = start * 4; counts[n++] = count; }
        if (!n) return;
        gl.viewport(i % 3 * side, Math.floor(i / 3) * side, side, side);
        gl.uniformMatrix4fv(viewAt, false, m);
        multi.multiDrawElementsWEBGL(gl.TRIANGLES, counts, 0, gl.UNSIGNED_INT, starts, 0, n);
      });
    };
    // What the picture adds to the list, one triangle of every little square at a time.
    const learn = (picture, list, out) => {
      gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(blank);
      gl.useProgram(reduce);
      gl.uniform2i(reduceMarks, out ? 2 : 0, out ? 3 : 1);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, known.color);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, picture.color);
      gl.bindFramebuffer(gl.FRAMEBUFFER, list.frame);
      gl.viewport(0, 0, ...small);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.useProgram(note);
      gl.uniform2i(noteMarks, out ? 2 : 0, out ? 3 : 1);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, list.color);
      gl.bindFramebuffer(gl.FRAMEBUFFER, known.frame);
      gl.viewport(0, 0, 2048, 2048);
      gl.enable(gl.BLEND);
      gl.drawArrays(gl.POINTS, 0, small[0] * small[1]);
      gl.disable(gl.BLEND);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.enable(gl.DEPTH_TEST);
    };
    const channel = new MessageChannel(), waiting = [];
    channel.port1.onmessage = () => waiting.shift()();
    const tick = () => new Promise(done => { waiting.push(done); channel.port2.postMessage(0); });

    // Which place next: a random one, or one of a tile that gave new triangles lately.
    const amount = eyes.length / 4, lists = [];
    for (let i = 0; i < amount; i++) (lists[tiles[i]] ??= []).push(i);
    const all = lists.flatMap((list, name) => list ? [name] : []), gain = new Float64Array(lists.length).fill(4000), visits = new Uint32Array(lists.length);
    const pick = turn => {
      if (weigh || turn % 2) return Math.floor(random() * amount);
      let sum = 0;
      for (const name of all) sum += gain[name] + .05;
      let left = random() * sum;
      for (const name of all) if ((left -= gain[name] + .05) <= 0) return lists[name][Math.floor(random() * lists[name].length)];
      return Math.floor(random() * amount);
    };
    const began = performance.now(), rows = [], before = count();
    let places = 0, turn = 0, row = {places: 0, plain: 0, holes: 0}, total = before;
    const finish = async slot => {
      while (true) {
        const status = gl.clientWaitSync(slot.sync, 0, 0);
        if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) break;
        await tick();
      }
      gl.deleteSync(slot.sync);
      slot.sync = null;
      let fresh = 0;
      slot.buffers.forEach((buffer, k) => {
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, slot.bytes);
        let holes = 0;
        for (let i = 3; i < slot.bytes.length; i += 4) if (slot.bytes[i]) { holes += slot.bytes[i]; fresh++; }
        if (slot.plain && !k) row.holes += holes;
      });
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      if (slot.plain) row.plain++;
      const {name} = slot;
      gain[name] = visits[name]++ ? gain[name] * .6 + fresh * .4 : fresh;
      slot.busy = fresh > 60;
      places++; row.places++;
    };
    let shown = began, rounds = 4;
    while (performance.now() - began < seconds * 1000) {
      const slot = ring[turn % slots];
      if (slot.sync) await finish(slot);
      rounds = slot.busy ?? true ? 4 : 1;
      const eye = pick(turn), [x, y, z, out] = eyes.subarray(eye * 4, eye * 4 + 4), angle = random() * Math.PI / 2;
      const views = sides.map(([fx, fy, fz, ux, uy, uz]) => {
        const f = turned(angle, [fx, fy, fz]), u = turned(angle, [ux, uy, uz]), r = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]];
        return {f, u, r, m: new Float32Array([r[0], u[0], -a * f[0], f[0], r[1], u[1], -a * f[1], f[1], r[2], u[2], -a * f[2], f[2], -dot(r, x, y, z), -dot(u, x, y, z), a * dot(f, x, y, z) + b, -dot(f, x, y, z)])};
      });
      gl.enable(gl.DEPTH_TEST);
      gl.useProgram(paint);
      gl.bindFramebuffer(gl.FRAMEBUFFER, pictures[0].frame);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      draw(kind[0], views, x, y, z);
      if (kind[1].triangles) { gl.enable(gl.CULL_FACE); draw(kind[1], views, x, y, z); gl.disable(gl.CULL_FACE); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, pictures[1].frame);
      gl.clear(gl.COLOR_BUFFER_BIT);
      draw(kind[turn % 4 === 1 || turn % 8 === 2 ? 3 : 2], views, x, y, z);
      pictures.forEach((picture, k) => {
        learn(picture, slot.lists[k], out);
        gl.bindFramebuffer(gl.FRAMEBUFFER, slot.lists[k].frame);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.buffers[k]);
        gl.readPixels(0, 0, ...small, gl.RGBA, gl.UNSIGNED_BYTE, 0);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        for (let i = 1; i < rounds; i++) learn(picture, again, out);
      });
      if (weigh) measure();
      slot.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      Object.assign(slot, {name: tiles[eye], plain: turn % 2 === 1});
      turn++;
      if (performance.now() - shown > 15000) {
        shown = performance.now();
        rows.push(row);
        const now = count();
        console.log(`${places} places in ${((shown - began) / 1000).toFixed(0)} s, ${now - total} new triangles, ${(row.holes / Math.max(1, row.plain) / (width * height) * 1e6).toFixed(2)} pixels of a million were missing`);
        total = now;
        row = {places: 0, plain: 0, holes: 0};
      }
    }
    for (const slot of ring) if (slot.sync) await finish(slot);
    total = count();
    await fetch('seen', {method: 'POST', body: seen});
    if (weigh) {
      const all = new Float32Array(2048 * 2048 * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, sums.frame);
      gl.readPixels(0, 0, 2048, 2048, gl.RGBA, gl.FLOAT, all);
      await fetch('weights', {method: 'POST', body: Float32Array.from({length: seen.length * 2}, (_, i) => all[(i >> 1) * 4 + (i & 1) * 3])});
    }
    return {places, found: total - before, error: gl.getError(), triangles: kind.map(({triangles}) => triangles), corners: kind.map(({corners}) => corners)};
  };
}

// A number for every triangle, made of where its corners are. The marks are kept
// under it, so they outlive a new export of the school: only what was moved or
// added since has to be looked for again.
export function namesOf(asked) {
  const bits = new Int32Array(asked.buffer, asked.byteOffset, asked.length), names = new Uint32Array(asked.length / 9);
  for (let t = 0; t < names.length; t++) {
    let hash = 0x9e3779b9;
    for (let k = t * 9; k < t * 9 + 9; k++) { hash = Math.imul(hash ^ bits[k], 0x85ebca6b); hash ^= hash >>> 13; hash = Math.imul(hash, 0xc2b2ae35); hash ^= hash >>> 16; }
    names[t] = hash;
  }
  return names;
}
export const packMarks = (names, seen) => Buffer.concat([Buffer.from(names.buffer, names.byteOffset, names.byteLength), seen]);
export function readMarks(names, kept) {
  const seen = Buffer.alloc(names.length), count = Math.floor((kept?.length ?? 0) / 5);
  if (!count) return seen;
  const old = new Uint32Array(Uint8Array.from(kept.subarray(0, count * 4)).buffer), marks = kept.subarray(count * 4), found = new Map();
  for (let i = 0; i < count; i++) if (marks[i]) found.set(old[i], found.get(old[i]) | marks[i]);
  for (let i = 0; i < names.length; i++) seen[i] = found.get(names[i]) ?? 0;
  return seen;
}

// What the runs before have seen stays true: marks are only added.
export async function look({asked, kinds, eyes, tiles}, {seconds = 60, cache, seed = 1, side = 640, weigh = false, say = console.log} = {}) {
  const count = asked.length / 9, names = namesOf(asked);
  let seen = readMarks(names, cache && await readFile(cache).catch(() => null));
  say(`${seen.reduce((sum, value) => sum + (value ? 1 : 0), 0)} of ${count} triangles were seen before`);
  if (!(seconds > 0)) return seen;
  const files = {soup: asked, kinds, seen, eyes, tiles};
  let weights;
  const server = createServer(async (request, response) => {
    if (request.method === 'POST') {
      const parts = [];
      for await (const part of request) parts.push(part);
      if (request.url === '/weights') weights = new Float32Array(Uint8Array.from(Buffer.concat(parts)).buffer);
      else seen = Buffer.concat(parts);
      return response.end();
    }
    const data = files[request.url.slice(1)];
    if (data) response.writeHead(200, {'content-type': 'application/octet-stream', 'content-length': data.byteLength}).end(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
    else response.writeHead(200, {'content-type': 'text/html'}).end('<!doctype html><script>(' + page + ')()</script>');
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const windows = process.platform === 'win32' ? ['--use-angle=d3d11'] : [];
  const browser = await chromium.launch({executablePath: process.env.CHROME_PATH || undefined, args: [...windows, '--enable-gpu', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding']});
  try {
    const tab = await browser.newPage();
    tab.on('pageerror', error => say(error.message));
    tab.on('console', message => { if (message.type() === 'log') say('  ' + message.text()); });
    await tab.goto('http://127.0.0.1:' + server.address().port + '/');
    const report = await tab.evaluate(options => window.search(options), {side, seconds, slots: 4, seed, weigh});
    if (seen.length !== count) throw Error('The marks came back broken');
    say(`${report.places} places, ${report.found} new triangles, triangles by kind ${report.triangles.join(' ')}` + (report.error ? ', error ' + report.error : ''));
    if (cache) await writeFile(cache, packMarks(names, seen));
    return Object.assign(seen, {report, weights});
  } finally {
    await browser.close();
    server.close();
  }
}

// Up to `most` places a tile of the school, more often at the height of a walker.
export function choosePlaces(list, {seed = 1, most = 160} = {}) {
  const random = dice(seed), tiles = new Map();
  for (const {x, y, z, out, weight = 1} of list) {
    const size = out ? 8 : 4, key = (out ? 'o' : 'i') + Math.floor(x / size) + ',' + Math.floor(y / 3.6) + ',' + Math.floor(z / size);
    const tile = tiles.get(key) ?? tiles.set(key, []).get(key), rank = random() ** (1 / weight);
    if (tile.length < most) { tile.push({x, y, z, out, rank}); if (tile.length === most) tile.sort((a, b) => a.rank - b.rank); continue; }
    if (rank < tile[0].rank) continue;
    let at = 0;
    while (at + 1 < most && tile[at + 1].rank < rank) { tile[at] = tile[at + 1]; at++; }
    tile[at] = {x, y, z, out, rank};
  }
  const places = [...tiles.values()], eyes = new Float32Array(places.reduce((sum, tile) => sum + tile.length, 0) * 4), names = new Uint32Array(eyes.length / 4);
  let o = 0;
  places.forEach((tile, name) => { for (const {x, y, z, out} of tile) { eyes.set([x, y, z, out ? 1 : 0], o * 4); names[o++] = name; } });
  return {eyes, tiles: names};
}
