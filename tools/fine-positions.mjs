// gltfpack keeps 16 bits of a position, and that is 4 millimetres at the far end
// of the school: a sign half a millimetre in front of its board falls into it, and
// both flicker. The exact positions come from a second run without rounding, and
// every corner is written again in steps of a quarter of a millimetre.
//   node tools/fine-positions.mjs packed.glb exact.glb out.glb [bits after the point of a metre]
import {readFile, writeFile} from 'node:fs/promises';
import {MeshoptDecoder, MeshoptEncoder} from 'meshoptimizer';
import {readGlb, writeGlb} from './raw-glb.mjs';

const packing = 'EXT_meshopt_compression', reach = .012;     // metres a corner may have moved
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);

function unpack({gltf, bin}, number) {
  const {count, byteStride, byteOffset = 0, byteLength, mode, filter} = gltf.bufferViews[number].extensions[packing];
  const data = new Uint8Array(count * byteStride);
  MeshoptDecoder.decodeGltfBuffer(data, count, byteStride, bin.subarray(byteOffset, byteOffset + byteLength), mode, filter);
  return new Float32Array(data.buffer);
}

// Where the corners of one primitive really are: the nearest of the exact ones.
function nearest(rounded, exact) {
  const cells = new Map(), cell = reach, name = (x, y, z) => x * 73856093 ^ y * 19349663 ^ z * 83492791, out = new Float32Array(rounded.length);
  const cellOf = (list, i) => [0, 1, 2].map(axis => Math.floor(list[i + axis] / cell));
  for (let i = 0; i < exact.length; i += 3) {
    const key = name(...cellOf(exact, i)), own = cells.get(key);
    if (own) own.push(i); else cells.set(key, [i]);
  }
  let worst = 0;
  for (let i = 0; i < rounded.length; i += 3) {
    const [x, y, z] = cellOf(rounded, i);
    let best = Infinity, found = -1;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (const o of cells.get(name(x + dx, y + dy, z + dz)) ?? []) {
      const way = (exact[o] - rounded[i]) ** 2 + (exact[o + 1] - rounded[i + 1]) ** 2 + (exact[o + 2] - rounded[i + 2]) ** 2;
      if (way < best) { best = way; found = o; }
    }
    if (!(best <= reach * reach * 3)) throw Error('A corner has no exact place near ' + rounded.subarray(i, i + 3).join(' '));
    worst = Math.max(worst, best);
    out.set(exact.subarray(found, found + 3), i);
  }
  return {out, worst: Math.sqrt(worst)};
}

export function finePositions(packedBytes, exactBytes, bits = 12) {
  const packed = readGlb(packedBytes), exact = readGlb(exactBytes), {gltf, bin} = packed;
  const views = new Map(), exactViews = new Map(), done = new Map();
  let worst = 0;
  gltf.meshes.forEach((mesh, m) => mesh.primitives.forEach((primitive, p) => {
    const twin = exact.gltf.meshes[m].primitives[p], accessor = gltf.accessors[primitive.attributes.POSITION], other = exact.gltf.accessors[twin.attributes.POSITION];
    if (gltf.materials[primitive.material].name !== exact.gltf.materials[twin.material].name || gltf.accessors[primitive.indices].count !== exact.gltf.accessors[twin.indices].count) throw Error('The two files differ in mesh ' + m);
    if (done.has(primitive.attributes.POSITION)) return;
    if (!views.has(accessor.bufferView)) views.set(accessor.bufferView, unpack(packed, accessor.bufferView));
    if (!exactViews.has(other.bufferView)) exactViews.set(other.bufferView, unpack(exact, other.bufferView));
    const from = (accessor.byteOffset ?? 0) / 4, start = (other.byteOffset ?? 0) / 4, own = views.get(accessor.bufferView).subarray(from, from + accessor.count * 3);
    const found = nearest(own, exactViews.get(other.bufferView).subarray(start, start + other.count * 3));
    worst = Math.max(worst, found.worst);
    done.set(primitive.attributes.POSITION, true);
    own.set(found.out);
    // The limits of the box have to follow.
    accessor.min = [Infinity, Infinity, Infinity]; accessor.max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < own.length; i++) { const value = Math.round(own[i] * 2 ** bits) / 2 ** bits, axis = i % 3; accessor.min[axis] = Math.min(accessor.min[axis], value); accessor.max[axis] = Math.max(accessor.max[axis], value); }
  }));
  const chunks = [];
  let offset = 0;
  gltf.bufferViews.forEach((view, number) => {
    const place = view.extensions?.[packing] ?? view;
    let bytes = bin.subarray(place.byteOffset ?? 0, (place.byteOffset ?? 0) + place.byteLength);
    if (views.has(number)) {
      // Whole steps with one exponent for all: the bytes of neighbours resemble each other.
      const values = views.get(number), words = new Uint32Array(values.length);
      for (let i = 0; i < values.length; i++) {
        const steps = Math.round(values[i] * 2 ** bits);
        if (Math.abs(steps) >= 2 ** 23) throw Error('Too far away for this precision: ' + values[i]);
        words[i] = (-bits & 255) << 24 | steps & 0xffffff;
      }
      bytes = MeshoptEncoder.encodeGltfBuffer(new Uint8Array(words.buffer), place.count, place.byteStride, place.mode);
    }
    place.byteOffset = offset;
    place.byteLength = bytes.byteLength;
    chunks.push(bytes);
    offset += Math.ceil(bytes.byteLength / 4) * 4;
  });
  gltf.buffers[0].byteLength = offset;
  return {bytes: writeGlb(gltf, chunks), worst, positions: [...views.keys()].reduce((sum, number) => sum + gltf.bufferViews[number].extensions[packing].byteLength, 0)};
}

if (process.argv[1]?.endsWith('fine-positions.mjs')) {
  const [packed, exact, out, bits = '12'] = process.argv.slice(2);
  const {bytes, worst, positions} = finePositions(await readFile(packed), await readFile(exact), +bits);
  await writeFile(out, bytes);
  console.log(`corners moved back by up to ${(worst * 1000).toFixed(2)} mm; positions ${positions} bytes, file ${bytes.length} bytes`);
}
