// Reads and writes the plain GLB that Blender exports: no compression, one buffer.
const magic = 0x46546c67, jsonChunk = 0x4e4f534a, binChunk = 0x004e4942;
const kinds = {5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array};
const widths = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16};

export function readGlb(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== magic || view.getUint32(16, true) !== jsonChunk) throw Error('Not a GLB file');
  const length = view.getUint32(12, true), start = 20 + length;
  if (view.getUint32(start + 4, true) !== binChunk) throw Error('The GLB has no binary part');
  const gltf = JSON.parse(new TextDecoder().decode(bytes.subarray(20, start)));
  return {gltf, bin: bytes.subarray(start + 8, start + 8 + view.getUint32(start, true))};
}

// A copy of one accessor as a typed array of its own kind.
export function readAccessor({gltf, bin}, index) {
  const accessor = gltf.accessors[index], Kind = kinds[accessor.componentType], width = widths[accessor.type];
  if (accessor.sparse || accessor.bufferView === undefined) throw Error('Unexpected accessor');
  const view = gltf.bufferViews[accessor.bufferView], size = Kind.BYTES_PER_ELEMENT * width, stride = view.byteStride ?? size;
  const from = bin.byteOffset + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0), out = new Kind(accessor.count * width);
  if (stride === size) {
    new Uint8Array(out.buffer).set(new Uint8Array(bin.buffer, from, accessor.count * size));
  } else {
    const target = new Uint8Array(out.buffer), source = new Uint8Array(bin.buffer);
    for (let i = 0; i < accessor.count; i++) target.set(source.subarray(from + i * stride, from + i * stride + size), i * size);
  }
  return {array: out, width, count: accessor.count, normalized: Boolean(accessor.normalized), componentType: accessor.componentType, type: accessor.type};
}

export function writeGlb(gltf, chunks) {
  const json = new TextEncoder().encode(JSON.stringify(gltf)), jsonLength = Math.ceil(json.length / 4) * 4;
  const binLength = chunks.reduce((sum, chunk) => sum + Math.ceil(chunk.byteLength / 4) * 4, 0);
  const bytes = new Uint8Array(28 + jsonLength + binLength), view = new DataView(bytes.buffer);
  [magic, 2, bytes.length, jsonLength, jsonChunk].forEach((value, i) => view.setUint32(i * 4, value, true));
  bytes.fill(32, 20, 20 + jsonLength);
  bytes.set(json, 20);
  view.setUint32(20 + jsonLength, binLength, true);
  view.setUint32(24 + jsonLength, binChunk, true);
  let at = 28 + jsonLength;
  for (const chunk of chunks) {
    bytes.set(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength), at);
    at += Math.ceil(chunk.byteLength / 4) * 4;
  }
  return bytes;
}

// World matrix (column-major) of every node of the scene.
export function worldMatrices(gltf) {
  const matrices = new Array(gltf.nodes.length);
  const multiply = (a, b) => Array.from({length: 16}, (_, i) => {
    const column = i >> 2, row = i & 3;
    return a[row] * b[column * 4] + a[row + 4] * b[column * 4 + 1] + a[row + 8] * b[column * 4 + 2] + a[row + 12] * b[column * 4 + 3];
  });
  const own = ({matrix, translation: t = [0, 0, 0], rotation: [x, y, z, w] = [0, 0, 0, 1], scale: s = [1, 1, 1]}) => matrix ?? [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
    ...t, 1];
  const visit = (index, parent) => {
    const node = gltf.nodes[index];
    matrices[index] = parent ? multiply(parent, own(node)) : own(node);
    for (const child of node.children ?? []) visit(child, matrices[index]);
  };
  for (const root of gltf.scenes[gltf.scene ?? 0].nodes) visit(root, null);
  return matrices;
}
