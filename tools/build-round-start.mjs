// The network map for Hunt and rooms, light enough for school internet: exactly
// the verified geometry of its streaming core, with small pictures and half the
// lighting field. The full pictures follow while the round is already running.
import {createHash} from 'node:crypto';
import {gunzipSync, gzipSync, inflateSync} from 'node:zlib';
import {mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {readStreamGlb, writeGlb} from './build-map-stream.mjs';
import {buildV108Start, halveField, splitField, writePack} from './build-v108-start.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const align = n => (n + 3) & ~3;

// Same scene and streams, other pictures. Nothing but image views may move.
export function withPictures(core, previewOf) {
  const {gltf, bin} = readStreamGlb(core), pictures = new Set(gltf.images.map(image => image.bufferView));
  const light = structuredClone(gltf), chunks = [];
  let at = 0;
  const place = data => {
    const start = at;
    chunks.push(data, new Uint8Array(align(data.length) - data.length));
    at += align(data.length);
    return start;
  };
  const part = view => bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
  gltf.bufferViews.forEach((view, index) => {
    if (pictures.has(index)) return;
    const packed = view.extensions?.EXT_meshopt_compression, target = light.bufferViews[index];
    if (packed) {
      if (packed.buffer !== 0) throw Error('Unexpected compressed buffer');
      target.extensions.EXT_meshopt_compression.byteOffset = place(part(packed));
    } else {
      if (view.buffer !== 0) throw Error('Unexpected map buffer');
      target.byteOffset = place(part(view));
    }
  });
  const authored = gltf.images.map((image, index) => {
    const data = part(gltf.bufferViews[image.bufferView]), small = previewOf(data);
    const keep = data.length <= small.length;
    light.bufferViews[image.bufferView] = {buffer:0, byteOffset:place(keep ? data : small), byteLength:keep ? data.length : small.length};
    light.images[index] = {...image, mimeType:keep ? image.mimeType : 'image/webp'};
    return {data, small:!keep};
  });
  light.buffers[0] = {...light.buffers[0], byteLength:at};
  return {file:writeGlb(light, Buffer.concat(chunks)), authored, gltf, light};
}

// Byte for byte the same geometry: collision on the server never disagrees.
export function sameGeometry(core, file) {
  const a = readStreamGlb(core), b = readStreamGlb(file);
  for (const key of ['nodes', 'meshes', 'materials', 'textures', 'samplers', 'scenes', 'accessors'])
    if (JSON.stringify(a.gltf[key]) !== JSON.stringify(b.gltf[key])) return false;
  const pictures = new Set(a.gltf.images.map(image => image.bufferView));
  return a.gltf.bufferViews.length === b.gltf.bufferViews.length && a.gltf.bufferViews.every((view, index) => {
    if (pictures.has(index)) return true;
    const read = ({gltf, bin}) => {
      const item = gltf.bufferViews[index].extensions?.EXT_meshopt_compression ?? gltf.bufferViews[index];
      return bin.subarray(item.byteOffset ?? 0, (item.byteOffset ?? 0) + item.byteLength);
    };
    return Buffer.compare(read(a), read(b)) === 0;
  });
}

export async function buildRoundStart(root, {check = false, v108 = false} = {}) {
  // Older export commands may still pass --v108. It now shares the Free Play packs.
  if (v108) return buildV108Start(root, {check});
  const at = path => resolve(root, path), base = 'dist/room-305/';
  const manifest = JSON.parse(await readFile(at(base + 'school-map.json')));
  const pin = manifest.geometry.sha256.slice(0, 16), folder = 'maps/round-' + pin + '/';
  const stream = JSON.parse(await readFile(at(base + 'maps/stream-v1-' + pin + '.json')));
  const core = await readFile(at(base + stream.core.url));
  if (sha(core) !== stream.core.sha256) throw Error('The round pack needs the verified school core');
  const previews = new Map();
  for (const name of await readdir(at('preview-assets/round-start'))) {
    if (name.startsWith('image-')) previews.set(name.slice(6, 30), await readFile(at('preview-assets/round-start/' + name)));
  }
  const {file, authored, gltf} = withPictures(core, data => {
    const small = previews.get(sha(data).slice(0, 24));
    if (!small) throw Error('Missing round preview; run tools/make-round-start-previews.mjs');
    return small;
  });
  if (!sameGeometry(core, file)) throw Error('The round pack changed the network map');
  const field = await readFile(at(base + 'school-field-' + pin + '-r2.bin'));
  const {light, sky} = splitField(inflateSync(field));
  const streamed = new Set(stream.chunks.flatMap(chunk => chunk.images));
  const late = authored.flatMap(({small}, index) => small && !streamed.has(index) ? [index] : []);
  const contents = [
    ['round', writePack([['school', file], ['field', halveField(light)], ...sky.length ? [['skyline', sky]] : []])],
    ['images', writePack(late.map(index => [index + ' ' + gltf.images[index].mimeType, authored[index].data]))],
  ];
  const files = contents.map(([name, data]) => {
    const digest = sha(data), packed = gzipSync(data, {level:9});
    return {url:folder + name + '-' + digest.slice(0, 24) + '.bin', sha256:digest, bytes:data.length, transfer:packed.length, packed};
  });
  const plan = {geometry:manifest.geometry.sha256, core:stream.core.sha256, authored:late, files:files.map(({packed, ...item}) => item)};
  const pinned = at('round-start.json'), current = await readFile(pinned, 'utf8').then(JSON.parse, () => null);
  const identity = value => JSON.stringify({...value, files:value?.files?.map(({transfer, ...item}) => item)});
  if (identity(current) !== identity(plan)) {
    if (check || !process.argv.includes('--pin')) throw Error('The round pack differs from round-start.json; run tools/build-round-start.mjs --pin');
    await writeFile(pinned, JSON.stringify(plan, null, 2) + '\n');
  }
  const target = at(base + folder);
  if (!check) {
    await mkdir(target, {recursive:true});
    const keep = new Set(files.map(item => item.url.split('/').pop()));
    for (const name of await readdir(target)) if (!keep.has(name)) await rm(resolve(target, name));
  }
  for (const item of files) {
    const path = at(base + item.url);
    if (check) {
      if (sha(gunzipSync(await readFile(path))) !== item.sha256) throw Error('Stale round pack: ' + item.url);
    } else await writeFile(path, item.packed);
  }
  console.log('Verified round start pack: ' + files.map(item => (item.transfer / 1e6).toFixed(2) + ' MB').join(' + ') + '.');
  return plan;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildRoundStart(resolve(dirname(fileURLToPath(import.meta.url)), '..'), {check:process.argv.includes('--check'), v108:process.argv.includes('--v108')});
}
