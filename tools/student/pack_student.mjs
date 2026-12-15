// node tools/student/pack_student.mjs build/student/student.glb
// Reuse identical animation accessors across the sixteen clips. Compare decoded
// bytes, including the accessor type, so repeated poses derive from one sample.
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {readStudentGlb} from './repair_student_skin.mjs';

const input = process.argv[2];
const output = join(dirname(input), 'packed.glb');
execFileSync('node_modules/.bin/gltfpack', ['-i', input, '-o', output, '-cc', '-kn', '-km',
  '-vp', '13', '-vn', '7', '-vc', '5']);
// Preserve the exact gameplay samples (including the footstep clock). Blender
// versions differ in curve interpolation and can reorder the left/right limbs.
const {json, binary: packed} = readStudentGlb(readFileSync(output));
const {json: source, binary: original} = readStudentGlb(readFileSync('dist/characters/student-v2.glb'));
const start = gltf => Math.min(...gltf.animations.flatMap(a=>a.samplers.flatMap(s=>[s.input,s.output])));
const offset = start(json), base = start(source);
const viewStart = json.accessors[offset].bufferView;
const compressed = v => v.extensions.EXT_meshopt_compression;
let size = compressed(json.bufferViews[viewStart]).byteOffset;
let fallback = json.bufferViews[viewStart].byteOffset;
const chunks = [packed.subarray(0, size)];
json.bufferViews.length = viewStart;
json.accessors.length = offset;
const remapped = new Map();
for (const accessor of source.accessors.slice(base)) {
  const index = accessor.bufferView;
  if (!remapped.has(index)) {
    const view = structuredClone(source.bufferViews[index]);
    const ext = compressed(view);
    const end = ext.byteOffset + ext.byteLength;
    const pad = (4 - ext.byteLength % 4) % 4;
    chunks.push(original.subarray(ext.byteOffset, end), Buffer.alloc(pad));
    ext.byteOffset = size;
    size += ext.byteLength + pad;
    view.byteOffset = fallback;
    fallback += view.byteLength;
    remapped.set(index, json.bufferViews.push(view)-1);
  }
  json.accessors.push({...accessor, bufferView:remapped.get(index)});
}
json.buffers[0].byteLength = size;
json.buffers[1].byteLength = fallback;
const binary = Buffer.concat(chunks);
json.animations = source.animations;
for (const animation of json.animations) {
  for (const sampler of animation.samplers) {
    sampler.input += offset-base;
    sampler.output += offset-base;
  }
  for (const {target} of animation.channels) {
    const name = source.nodes[target.node].name;
    target.node = json.nodes.findIndex(n=>n.name===name);
    if (target.node < 0) throw Error('Missing student joint '+name);
  }
}
await MeshoptDecoder.ready;
const views = new Map();
function sample(index) {
  const a = json.accessors[index];
  const ext = json.bufferViews[a.bufferView].extensions.EXT_meshopt_compression;
  if (!views.has(a.bufferView)) {
    const decoded = Buffer.alloc(ext.count * ext.byteStride);
    MeshoptDecoder.decodeGltfBuffer(decoded, ext.count, ext.byteStride,
      binary.subarray(ext.byteOffset, ext.byteOffset + ext.byteLength), ext.mode, ext.filter);
    views.set(a.bufferView, decoded);
  }
  const offset = a.byteOffset || 0;
  return a.bufferView + ':' + views.get(a.bufferView).subarray(offset, offset+a.count*ext.byteStride).toString('base64');
}
const first = Math.min(...json.animations.flatMap(a=>a.samplers.flatMap(s=>[s.input,s.output])));
const accessors = json.accessors.slice(0, first);
const known = new Map();
function remap(index) {
  const key = sample(index);
  if (!known.has(key)) known.set(key, accessors.push(json.accessors[index])-1);
  return known.get(key);
}
for (const animation of json.animations) {
  const samplers = [];
  for (const channel of animation.channels) {
    const {input,output} = animation.samplers[channel.sampler];
    const t = remap(input), v = remap(output);
    const i = samplers.findIndex(s=>s.input===t && s.output===v);
    channel.sampler = i<0 ? samplers.push({input:t,output:v})-1 : i;
  }
  animation.samplers = samplers;
}
json.accessors = accessors;
const data = Buffer.from(JSON.stringify(json));
const header = Buffer.alloc(20 + Math.ceil(data.length/4)*4 + 8, 32);
header.write('glTF');
header.writeUInt32LE(2,4);
header.writeUInt32LE(header.length+binary.length,8);
header.writeUInt32LE(header.length-28,12);
header.write('JSON',16);
data.copy(header,20);
header.writeUInt32LE(binary.length,header.length-8);
header.writeUInt32LE(0x004e4942,header.length-4);
for (const path of ['dist','dist/room-305']) {
  writeFileSync(join(path,'characters/student-v3.glb'),Buffer.concat([header,binary]));
}
console.log('Packed student:', header.length+binary.length, 'bytes');
