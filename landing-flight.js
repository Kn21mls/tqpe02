// The menu's fly-through: one number, T, drives the film and every caption.
// T runs from 0 (the corridor) to END (the floor seen from above).
export const END = 9.8;

export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const lin = (t, a, b) => clamp((t - a) / (b - a));
export const mix = (a, b, k) => a + (b - a) * k;
export const easeOut = x => 1 - (1 - x) ** 3;
export const easeIn = x => x ** 3;
export const easeIO = x => x < .5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2;

// Places where the flight can rest: keys and the round button step through them.
export const beats = Object.freeze({hero: 0, room: 5.3, modes: 6.98, above: 8.5, friends: END});

export function nextBeat(t, direction = 1) {
  const stops = Object.values(beats);
  return direction > 0 ? stops.find(stop => stop > t + .12) ?? END : stops.findLast(stop => stop < t - .12) ?? 0;
}

// Film file: "NISF", frame count, width, height (uint32), then per frame its
// T (float32) and byte length (uint32), then the images back to back. Frames lie
// in the order they should arrive (flight_times.py): the resting places, then a
// sparse pass over the whole flight, then the rest. `frames` is in play order,
// `arrival` says which of them comes next.
const HEAD = 16;
export function readFlightHeader(bytes) {
  if (bytes.byteLength < HEAD) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) !== 0x4e495346) throw new Error('Not a menu film');
  const count = view.getUint32(4, true), start = HEAD + count * 8;
  if (!count || count > 2000) throw new Error('Unreasonable menu film');
  if (bytes.byteLength < start) return null;
  const frames = [];
  let offset = start;
  for (let i = 0; i < count; i++) {
    const length = view.getUint32(HEAD + i * 8 + 4, true);
    frames.push({t: view.getFloat32(HEAD + i * 8, true), offset, length});
    offset += length;
  }
  const filed = [...frames];
  frames.sort((a, b) => a.t - b.t);
  return {width: view.getUint32(8, true), height: view.getUint32(12, true), frames, arrival: filed.map(frame => frames.indexOf(frame)), size: offset};
}

// Hands over each frame as soon as its last byte arrives, so every scene has its
// picture while the rest of the film is still on its way.
export async function streamFlight(body, onHeader, onFrame) {
  const reader = body.getReader();
  let held = new Uint8Array(0), header, filled = 0, next = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    if (!header) {
      const joined = new Uint8Array(held.length + value.length);
      joined.set(held);
      joined.set(value, held.length);
      held = joined;
      header = readFlightHeader(held);
      if (!header) continue;
      filled = Math.min(held.length, header.size);
      const all = new Uint8Array(header.size);
      all.set(held.subarray(0, filled));
      held = all;
      onHeader(header);
    } else {
      const part = value.subarray(0, header.size - filled);
      held.set(part, filled);
      filled += part.length;
    }
    for (let frame; (frame = header.frames[header.arrival[next]]) && frame.offset + frame.length <= filled; next++) {
      onFrame(header.arrival[next], held.slice(frame.offset, frame.offset + frame.length));
    }
  }
  if (!header || next < header.frames.length) throw new Error('Menu film ended early');
}

// Which two frames surround T, and how far between them it falls.
export function frameAt(times, t) {
  let low = 0, high = times.length - 1;
  if (t <= times[0]) return {i: 0, k: 0};
  if (t >= times[high]) return {i: high, k: 0};
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (times[middle] <= t) low = middle; else high = middle;
  }
  return {i: low, k: (t - times[low]) / (times[high] - times[low])};
}

// The TV in room 305 keeps hissing while the camera rests there. Its corners in
// the 1600 x 900 picture (clockwise from top left), from film.py --tv.
export const tv = Object.freeze([
  [5.0, 1336.0, 298.1, 1699.1, 226.1, 1681.0, 590.1, 1329.6, 513.3],
  [5.28, 1372.5, 296.8, 1781.8, 220.1, 1760.9, 603.1, 1365.5, 518.5],
  [5.56, 1398.1, 296.8, 1841.5, 217.3, 1818.6, 613.9, 1390.5, 523.0],
  [5.84, 1411.5, 298.3, 1873.4, 218.6, 1849.3, 622.2, 1403.7, 526.8],
  [6.12, 1414.0, 300.9, 1879.0, 223.2, 1854.5, 627.8, 1406.1, 529.7],
  [6.4, 1419.2, 299.3, 1887.8, 223.8, 1860.8, 629.9, 1410.5, 528.7],
  [6.68, 1428.1, 294.2, 1903.1, 221.7, 1870.6, 630.3, 1417.6, 524.5],
  [6.96, 1438.5, 287.2, 1921.1, 220.6, 1880.1, 631.7, 1425.3, 518.5],
]);
export function quadAt(quads, t) {
  const {i, k} = frameAt(quads.map(row => row[0]), t);
  const a = quads[i], b = quads[Math.min(i + 1, quads.length - 1)];
  return a.slice(1).map((v, j) => mix(v, b[j + 1], k));
}
// CSS matrix3d that lays a w x h box onto four corners.
export function quadMatrix(w, h, [x0, y0, x1, y1, x2, y2, x3, y3]) {
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const d = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / d, q = (dx1 * dy3 - dx3 * dy1) / d;
  return [(x1 - x0 + g * x1) / w, (y1 - y0 + g * y1) / w, 0, g / w,
    (x3 - x0 + q * x3) / h, (y3 - y0 + q * y3) / h, 0, q / h,
    0, 0, 1, 0, x0, y0, 0, 1];
}

// Where each mode's link goes. Free Play lives in its own build.
export const modes = Object.freeze(['free', 'hunt', 'seek', 'operators']);
export function links(mode, search = '') {
  const stream = new URLSearchParams(search).get('mapStream') === '1' ? '?mapStream=1' : '';
  const solo = '/room-305/index.html' + stream + '#solo';
  // Modes with a solo round start at once. Friends come in through the room links.
  const play = id => id === 'free' ? solo : id === 'hunt' ? '/room-305/index.html#hunt' : '/index.html?play-mode=' + id + '#play';
  const room = tab => '/index.html?entry=' + tab + (['free', 'hunt'].includes(mode) ? '' : '&play-mode=' + mode);
  return {solo, play, room};
}
