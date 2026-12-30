// A light, complete building to walk in while the rest of the school arrives.
// tools/build-v107-start.mjs authors the packs; school-start.json pins them.
import {Source, Texture} from 'three';
import plan from './school-start.json' with {type:'json'};
import {canUnzip, download, unzip} from './rc07-transfer.js';

export const [building, furniture, decor, whole, authoredImages] = plan.files.keys();
export const transferBytes = index => plan.files[index].transfer;
export const packUrl = index => plan.files[index].url;
// Pictures outside the distance-based texture stream; they arrive last.
export const authored = plan.authored;
export const canStartFast = hash => hash === plan.geometry && canUnzip && Boolean(globalThis.crypto?.subtle);

async function matches(bytes, sha256) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('') === sha256;
}

export function openPack(data) {
  const size = new DataView(data.buffer, data.byteOffset).getUint32(0, true);
  const files = new Map();
  let at = 4 + size;
  for (const [name, bytes] of JSON.parse(new TextDecoder().decode(data.subarray(4, at)))) {
    files.set(name, data.subarray(at, at + bytes));
    at += bytes;
  }
  if (at !== data.length) throw Error('Damaged start pack');
  return files;
}

export const readPack = (index, options) => readVerified(plan.files[index], options);
export async function readVerified({url, sha256, transfer}, {signal, report = () => {}, priority = 'low'} = {}) {
  for (const cache of ['default', 'reload']) {
    const data = await unzip(await download(url, {signal, priority, cache, report:received => report(Math.min(received, transfer))}));
    if (await matches(data, sha256)) return openPack(data);
  }
  throw Error('Start pack does not match this release: ' + url);
}

function writeModel(scene, chunks) {
  const pad = (4 - scene.length % 4) % 4, json = scene.length + pad;
  const binary = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const file = new Uint8Array(28 + json + binary), view = new DataView(file.buffer);
  [0x46546c67, 2, file.length, json, 0x4e4f534a].forEach((value, i) => view.setUint32(4 * i, value, true));
  file.set(scene, 20);
  file.fill(0x20, 20 + scene.length, 20 + json);
  view.setUint32(20 + json, binary, true);
  view.setUint32(24 + json, 0x004e4942, true);
  let at = 28 + json;
  for (const chunk of chunks) { file.set(chunk, at); at += chunk.length; }
  return file;
}
export const packModel = pack => writeModel(pack.get('scene'), [pack.get('geometry'), pack.get('images')]).buffer;

// Nothing is fetched twice: the complete school reuses the geometry already received.
export async function joinSchool(packs, scene) {
  const file = writeModel(scene.get('scene'), [...packs.map(pack => pack.get('geometry')), scene.get('images')]);
  if (!await matches(file, plan.complete.sha256)) throw Error('Joined school does not match this release');
  return file.buffer;
}

// Use img for object URLs: the page's policy forbids fetch(blob:).
export async function decodeImage(bytes, type = 'image/webp') {
  const url = URL.createObjectURL(new Blob([bytes], {type})), image = new Image();
  try {
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// The same loaders as the full lighting set, fed from the first pack.
export function packLook(pack) {
  const texture = async name => {
    const map = new Texture(await decodeImage(pack.get(name)));
    map.needsUpdate = true;
    return map;
  };
  return {
    finish:texture,
    lighting:{
      texture:url => texture(url.split('/').pop().replace('.png', '.webp')),
      albedo:name => texture('albedo-' + name + '.webp'),
      metadata:async url => JSON.parse(new TextDecoder().decode(pack.get(url.split('/').pop()))),
    },
    field:() => fieldOf(pack.get('field'), pack.get('skyline')),
  };
}

// Undo halveField() of the pack builder.
export function fieldOf(coded, skyline = null) {
  const size = coded.length / 4, raw = new Uint8Array(coded.length);
  let value = 0;
  for (let i = 0; i < coded.length; i++) {
    value = value + coded[i] & 255;
    raw[(i % size) * 4 + Math.floor(i / size)] = value;
  }
  return [raw, 128, 96, 24, skyline];
}

// Material textures of the pictures that arrive last, by image index. The loader
// forgets the origin of a texture it cloned for a second UV set; the shared
// source still tells.
export async function authoredTextures({scene, parser}, indices = authored) {
  const origin = new Map(), found = new Map();
  await Promise.all(indices.map(async index => {
    const texture = await parser.getDependency('texture', parser.json.textures.findIndex(item => item.source === index));
    origin.set(texture.source, index);
    found.set(index, new Set());
  }));
  scene.traverse(({material}) => {
    for (const value of Object.values(material ?? {})) {
      if (value?.isTexture) found.get(origin.get(value.source))?.add(value);
    }
  });
  return found;
}

// Same texture object, sharper picture. Every material and shader that already
// holds it follows, and the GPU storage is made anew for the new size.
export function sharpen(texture, image, renderer) {
  texture.dispose();
  texture.source = image instanceof Source ? image : new Source(image);
  texture.needsUpdate = true;
  renderer?.initTexture(texture);
}
