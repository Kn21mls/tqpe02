// Split the verified v108 school core by importance for slow school internet.
// Pack 0 is the building itself (floors, walls, stairs, every door), pack 1 the
// furniture around the first view, pack 2 heavy decor and the rooms further away.
// The geometry streams never repeat: joined in order behind the complete scene
// description they are the whole school again, with the same nodes, materials and
// image slots.
import {createHash} from 'node:crypto';
import {gunzipSync, gzipSync, inflateSync} from 'node:zlib';
import {mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import Encoder from 'meshoptimizer/meshopt_encoder.js';
import {readStreamGlb, writeGlb} from './build-map-stream.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const align = n => (n + 3) & ~3;
const packs = 3;

// Everything a player can fall through, bump into while walking or see as a hole,
// plus the materials that installDoors reads as one set.
const building = /^(floor|room_|wall_|ceiling|stair|courtyard|granite|door|kz_door|stainless$|f3_brass_handle|window|glass$|rail|roof|plenum|grid_bronze|f3_lino|f3 • f3_door_poster|paper_notice|fluor_tube|led_|kz_led|drop_|sign_|ic_sign|tactile|blind|roller|vertical_blind|stair_blind|hall_maple|values_panel|V104 • (Дуб (холл|светлый) рама|Свет за дверью)|column|bitumen|slab|concrete|V54 • |V74 • |V77 · |78 · (Серый|Светл|Минер|Штук)|85 · Керамика|90 · |7[79] · (Керамика|Серая|Тёплое|Потол|Стен|Плит))/;
// The outside of the building is only seen through night windows, and the metal
// grid between the ceiling tiles weighs as much as all the walls together.
const outside = /^(wall_ext|wall_facade|skirting|ceiling_108 · (V104|106) • Т профиль)/;
// A pane without its frame is not a hole yet: only the frames in the first view are.
const frame = /^window_frame/, view = 13;
// Small authored things around the first view: the entry desk, the seats, the hoop.
const nearView = [[60.5, -0.2, 27], [85, 7.2, 56]];
// Where a player can walk to before the last pack is here, from the entry in the atrium.
const start = [70.5, 34], walk = 26;

export function packOf(name, bytes, min, max) {
  const far = min && Math.hypot(...[0, 2].map((axis, i) => Math.max(min[axis] - start[i], start[i] - max[axis], 0)));
  if (building.test(name) && !outside.test(name) && !(frame.test(name) && far > view)) return 0;
  const near = min && min.every((v, i) => v >= nearView[0][i]) && max.every((v, i) => v <= nearView[1][i]);
  if (near && bytes < 9_000) return 0;
  return bytes < 60_000 && !(far > walk) ? 1 : 2;
}

const componentBytes = {5120:1, 5121:1, 5122:2, 5123:2, 5125:4, 5126:4};
const components = {SCALAR:1, VEC2:2, VEC3:3, VEC4:4};

export async function splitStart(core, previews) {
  await MeshoptDecoder.ready;
  await Encoder.ready;
  const {gltf, bin} = readStreamGlb(core);
  const compressed = gltf.bufferViews.map(view => view.extensions?.EXT_meshopt_compression);
  const decoded = compressed.map(view => {
    if (!view) return null;
    const data = new Uint8Array(view.count * view.byteStride);
    // Keep the filtered representation: the same filter runs once in the browser.
    MeshoptDecoder.decodeGltfBuffer(data, view.count, view.byteStride,
      bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength), view.mode, 'NONE');
    return data;
  });
  const range = accessor => {
    const stride = compressed[accessor.bufferView].byteStride;
    if (stride < componentBytes[accessor.componentType] * components[accessor.type]) throw Error('Unexpected accessor stride');
    return decoded[accessor.bufferView].subarray(accessor.byteOffset ?? 0, (accessor.byteOffset ?? 0) + accessor.count * stride);
  };
  const encode = (view, data) => Encoder.encodeGltfBuffer(data, data.length / view.byteStride, view.byteStride, view.mode);

  // Decide by whole primitives: the complete scene keeps its exact structure.
  const home = new Array(gltf.accessors.length).fill(packs);
  const claim = (index, pack) => { home[index] = Math.min(home[index], pack); };
  const chosen = [], instances = gltf.nodes.map(node => node.extensions?.EXT_mesh_gpu_instancing?.attributes);
  gltf.nodes.forEach((node, index) => {
    if (node.mesh === undefined) return;
    if (node.children) throw Error('Expected a flat map');
    gltf.meshes[node.mesh].primitives.forEach((primitive, slot) => {
      const accessors = [...Object.values(primitive.attributes), primitive.indices];
      const weight = accessors.reduce((sum, id) => sum + gzipSync(encode(compressed[gltf.accessors[id].bufferView], range(gltf.accessors[id])), {level:6}).length, 0);
      const position = gltf.accessors[primitive.attributes.POSITION], still = !instances[index] && !node.matrix && !node.translation;
      const pack = packOf(gltf.materials[primitive.material].name, weight, still && position.min, still && position.max);
      chosen.push({node:index, slot, pack, uses:[...accessors, ...Object.values(instances[index] ?? {})]});
    });
  });
  // Parts that share a stream travel together, so a pack only needs itself.
  for (let settled = false; !settled;) {
    settled = true;
    for (const part of chosen) {
      for (const id of part.uses) claim(id, part.pack);
      const pack = Math.min(...part.uses.map(id => home[id]));
      if (pack < part.pack) { part.pack = pack; settled = false; }
    }
  }

  // One stream per pack and source view.
  const views = [], accessors = gltf.accessors.map(accessor => ({...accessor}));
  const streams = Array.from({length:packs}, () => []);
  let virtual = 0;
  const packStart = [];
  let offset = 0;
  for (let pack = 0; pack < packs; pack++) {
    packStart.push(offset);
    compressed.forEach((view, source) => {
      if (!view) return;
      const chunks = [], placed = new Map();
      let bytes = 0;
      const id = views.length;
      gltf.accessors.forEach((accessor, index) => {
        if (accessor.bufferView !== source || home[index] !== pack) return;
        const key = (accessor.byteOffset ?? 0) + ':' + accessor.count;
        if (!placed.has(key)) {
          placed.set(key, bytes);
          chunks.push(range(accessor));
          bytes += chunks.at(-1).length;
        }
        Object.assign(accessors[index], {bufferView:id, byteOffset:placed.get(key)});
      });
      if (!bytes) return;
      const data = encode(view, new Uint8Array(Buffer.concat(chunks)));
      views.push({pack, view:{buffer:1, byteOffset:virtual, byteLength:bytes, ...(gltf.bufferViews[source].byteStride && {byteStride:gltf.bufferViews[source].byteStride}),
        ...(gltf.bufferViews[source].target && {target:gltf.bufferViews[source].target}),
        extensions:{EXT_meshopt_compression:{...view, buffer:0, byteOffset:offset, byteLength:data.length, count:bytes / view.byteStride}}}});
      streams[pack].push(data);
      virtual += align(bytes);
      const padding = align(data.length) - data.length;
      if (padding) streams[pack].push(new Uint8Array(padding));
      offset += align(data.length);
    });
  }
  if (home.some(pack => pack >= packs)) throw Error('Unassigned map accessor');
  packStart.push(offset);

  const bytesOf = image => { const view = gltf.bufferViews[image.bufferView]; return bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength); };
  // The complete scene: every pack in order, then small previews. Authored
  // images replace them in play, so signs never hold back furniture and items.
  const images = [], full = structuredClone({...gltf, accessors, bufferViews:views.map(item => item.view)});
  let at = offset;
  full.images = gltf.images.map((image, index) => {
    const data = previews.get(index);
    full.bufferViews.push({buffer:0, byteOffset:at, byteLength:data.length});
    images.push(data, new Uint8Array(align(data.length) - data.length));
    at += align(data.length);
    return {...image, mimeType:'image/webp', bufferView:full.bufferViews.length - 1};
  });
  full.buffers = [{byteLength:at}, {byteLength:virtual, extensions:{EXT_meshopt_compression:{fallback:true}}}];
  const geometry = streams.map(list => Buffer.concat(list));
  const complete = writeGlb(full, Buffer.concat([...geometry, ...images]));

  const scenes = geometry.map((data, pack) => packScene(gltf, accessors, views, chosen, data, pack, packStart[pack], previews));
  return {geometry, scenes, images:Buffer.concat(images), authored:gltf.images.map(bytesOf), full, complete, chosen};
}

// The joined packs must be the same school, vertex for vertex. The triangle codec
// may start a triangle from another corner; its winding and order never change.
export function sameSchool(original, joined) {
  const read = file => {
    const {gltf, bin} = readStreamGlb(file), views = new Map();
    return {gltf, values(index) {
      const accessor = gltf.accessors[index], view = gltf.bufferViews[accessor.bufferView].extensions.EXT_meshopt_compression;
      if (!views.has(accessor.bufferView)) {
        const data = new Uint8Array(view.count * view.byteStride);
        MeshoptDecoder.decodeGltfBuffer(data, view.count, view.byteStride, bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength), view.mode, view.filter);
        views.set(accessor.bufferView, data);
      }
      const start = accessor.byteOffset ?? 0, data = views.get(accessor.bufferView).slice(start, start + accessor.count * view.byteStride);
      if (view.mode !== 'TRIANGLES') return data;
      const indices = view.byteStride === 4 ? new Uint32Array(data.buffer) : new Uint16Array(data.buffer);
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = indices.subarray(i, i + 3);
        indices.set(a <= b && a <= c ? [a, b, c] : b <= c ? [b, c, a] : [c, a, b], i);
      }
      return data;
    }};
  };
  const a = read(original), b = read(joined);
  for (const key of ['nodes', 'meshes', 'materials', 'textures', 'samplers', 'scenes'])
    if (JSON.stringify(a.gltf[key]) !== JSON.stringify(b.gltf[key])) return false;
  return a.gltf.accessors.length === b.gltf.accessors.length &&
    a.gltf.images.length === b.gltf.images.length && a.gltf.accessors.every((_, i) => Buffer.compare(a.values(i), b.values(i)) === 0);
}

// A stand-alone view of one pack: only what it draws, with small image previews.
function packScene(gltf, accessors, views, chosen, geometry, pack, start, previews) {
  const picked = {accessors:new Map(), views:new Map(), materials:new Map(), textures:new Map(), images:new Map(), samplers:new Map()};
  const take = (map, id) => { if (!map.has(id)) map.set(id, map.size); return map.get(id); };
  const accessor = id => { take(picked.views, accessors[id].bufferView); return take(picked.accessors, id); };
  const nodes = [], meshes = [];
  gltf.nodes.forEach((node, index) => {
    const slots = chosen.filter(item => item.node === index && item.pack === pack);
    if (!slots.length) return;
    const primitives = slots.map(({slot}) => {
      const source = gltf.meshes[node.mesh].primitives[slot];
      return {...source, indices:accessor(source.indices), material:take(picked.materials, source.material),
        attributes:Object.fromEntries(Object.entries(source.attributes).map(([key, id]) => [key, accessor(id)]))};
    });
    const copy = structuredClone(node);
    const instancing = copy.extensions?.EXT_mesh_gpu_instancing;
    if (instancing) for (const [key, id] of Object.entries(instancing.attributes)) instancing.attributes[key] = accessor(id);
    copy.mesh = meshes.push({...gltf.meshes[node.mesh], primitives}) - 1;
    nodes.push(copy);
  });
  const remapTextures = value => {
    if (!value || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(remapTextures);
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key.endsWith('Texture') && Number.isInteger(item?.index)
      ? {...remapTextures(item), index:take(picked.textures, item.index)} : remapTextures(item)]));
  };
  const materials = [...picked.materials.keys()].map(id => remapTextures(gltf.materials[id]));
  const textures = [...picked.textures.keys()].map(id => {
    const {source, sampler, ...rest} = gltf.textures[id];
    return {...rest, source:take(picked.images, source), ...(sampler !== undefined && {sampler:take(picked.samplers, sampler)})};
  });
  const bufferViews = [...picked.views.keys()].map(id => {
    const view = structuredClone(views[id].view);
    view.extensions.EXT_meshopt_compression.byteOffset -= start;
    return view;
  });
  const chunks = [geometry];
  let at = geometry.length;
  const images = [...picked.images.keys()].map(id => {
    const data = previews.get(id);
    if (!data) throw Error('Missing start preview for image ' + id);
    bufferViews.push({buffer:0, byteOffset:at, byteLength:data.length});
    chunks.push(data, new Uint8Array(align(data.length) - data.length));
    at += align(data.length);
    return {name:gltf.images[id].name, mimeType:'image/webp', bufferView:bufferViews.length - 1};
  });
  const local = {...gltf, nodes, meshes, materials, textures, images, bufferViews,
    samplers:[...picked.samplers.keys()].map(id => gltf.samplers[id]),
    accessors:[...picked.accessors.keys()].map(id => ({...accessors[id], bufferView:picked.views.get(accessors[id].bufferView)})),
    scenes:[{nodes:nodes.map((_, i) => i)}], scene:0,
    buffers:[{byteLength:at}, {byteLength:Math.max(...views.map(({view}) => view.byteOffset + view.byteLength)), extensions:{EXT_meshopt_compression:{fallback:true}}}]};
  for (const key of ['images','textures','samplers']) if (!local[key].length) delete local[key];
  return {gltf:local, extra:Buffer.concat(chunks.slice(1))};
}

// The light of the lamps, then the roofs under the evening sky (bake-school-field.mjs).
export function splitField(raw) {
  const size = 256 * 192 * 24 * 4;
  return {light:raw.subarray(0, size), sky:raw.subarray(size)};
}

// Halve the lighting field across the floor plan and code it for deflate:
// one plane per channel, each value as the difference from its neighbour.
export function halveField(raw, [width, height, depth] = [256, 192, 24]) {
  const w = width / 2, h = height / 2, small = new Uint8Array(w * h * depth * 4);
  let at = 0;
  for (let c = 0; c < 4; c++) for (let z = 0; z < depth; z++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = ((z * height + 2 * y) * width + 2 * x) * 4 + c, row = width * 4;
    small[at++] = (raw[i] + raw[i + 4] + raw[i + row] + raw[i + row + 4] + 2) >> 2;
  }
  for (let i = small.length - 1; i > 0; i--) small[i] -= small[i - 1];
  return small;
}

// [length of the directory][directory][its files back to back], then gzip.
export function writePack(files) {
  const directory = Buffer.from(JSON.stringify(files.map(([name, data]) => [name, data.length])));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(directory.length);
  return Buffer.concat([size, directory, ...files.map(([, data]) => data)]);
}

export async function buildV108Start(root, {check = false} = {}) {
  const at = path => resolve(root, path), manifest = JSON.parse(await readFile(at('dist/room-305/school-v108.json')));
  const pin = manifest.geometry.sha256.slice(0, 16), folder = 'maps/start-' + pin + '/';
  const stream = JSON.parse(await readFile(at('dist/room-305/maps/stream-v1-' + pin + '.json')));
  const core = await readFile(at('dist/room-305/' + stream.core.url));
  if (sha(core) !== stream.core.sha256) throw Error('Start packs need the verified school core');
  const small = 'preview-assets/v108-start/';
  const {gltf, bin} = readStreamGlb(core);
  const previews = new Map(await Promise.all(gltf.images.map(async (image, index) => {
    const view = gltf.bufferViews[image.bufferView], source = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    return [index, await readFile(at(small + 'image-' + sha(source).slice(0, 24) + '.webp'))];
  })));
  const {geometry, scenes, images, authored, full, complete} = await splitStart(core, previews);
  if (!sameSchool(core, complete)) throw Error('Start packs do not add up to the verified school');
  const field = await readFile(at('dist/room-305/school-field-' + pin + '-r2.bin'));
  const {light, sky} = splitField(inflateSync(field));
  const extras = [['field', halveField(light)], ['skyline', sky], ['floor-irradiance.json', await readFile(at('dist/room-305/v108/floor-irradiance.json'))]];
  for (const name of (await readdir(at(small))).sort()) if (!name.startsWith('image-')) extras.push([name, await readFile(at(small + name))]);
  const contents = scenes.map((scene, pack) => writePack([
    ['scene', Buffer.from(JSON.stringify(scene.gltf))], ['geometry', geometry[pack]], ['images', scene.extra],
    ...(pack ? [] : extras)]));
  contents.push(writePack([['scene', Buffer.from(JSON.stringify(full))], ['images', images]]));
  // Images the texture stream does not already sharpen by distance.
  const streamed = new Set(stream.chunks.flatMap(chunk => chunk.images));
  contents.push(writePack(authored.flatMap((data, index) => streamed.has(index) ? [] : [[index + ' ' + gltf.images[index].mimeType, data]])));
  const names = ['pack0', 'pack1', 'pack2', 'whole', 'images'];
  const files = contents.map((data, index) => {
    const digest = sha(data), packed = gzipSync(data, {level:9});
    return {url:folder + names[index] + '-' + digest.slice(0, 24) + '.bin', sha256:digest, bytes:data.length, transfer:packed.length, packed};
  });
  const plan = {geometry:manifest.geometry.sha256, core:stream.core.sha256, complete:{bytes:complete.length, sha256:sha(complete)},
    authored:authored.flatMap((_, index) => streamed.has(index) ? [] : [index]),
    files:files.map(({packed, ...file}) => file)};
  // The browser bundle pins this table. gzip sizes only drive the progress bar.
  const pinned = at('school-start.json'), current = await readFile(pinned, 'utf8').then(JSON.parse, () => null);
  const identity = value => JSON.stringify({...value, files:value?.files?.map(({transfer, ...file}) => file)});
  if (identity(current) !== identity(plan)) {
    if (check || !process.argv.includes('--pin')) throw Error('Start packs differ from school-start.json; run tools/build-v108-start.mjs --pin');
    await writeFile(pinned, JSON.stringify(plan, null, 2) + '\n');
  }
  const target = at('dist/room-305/' + folder);
  if (!check) {
    await mkdir(target, {recursive:true});
    const keep = new Set(files.map(file => file.url.split('/').pop()));
    for (const name of await readdir(target)) if (!keep.has(name)) await rm(resolve(target, name));
  }
  for (const file of files) {
    const path = at('dist/room-305/' + file.url);
    if (check) {
      if (sha(gunzipSync(await readFile(path))) !== file.sha256) throw Error('Stale start pack: ' + file.url);
    } else await writeFile(path, file.packed);
  }
  console.log('Verified v108 start packs: ' + files.map(file => (file.transfer / 1e6).toFixed(2) + ' MB').join(' + ') + '.');
  return plan;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildV108Start(resolve(dirname(fileURLToPath(import.meta.url)), '..'), {check:process.argv.includes('--check')});
}
