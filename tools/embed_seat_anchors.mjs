import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {readPackedMapJSON} from './check_map_geometry.js';
import {validateSeatAnchors} from './seat-inventory.js';

const seatId = /^seat\.[a-z0-9_-]+(?:\.[a-z0-9_-]+)+$/;
const poses = new Set(['sit-chair', 'sit-sofa', 'sit-bench']);
const finiteVector = (value, length) => Array.isArray(value) && value.length === length && value.every(Number.isFinite);

export function embedSeatAnchors(bytes, declaration) {
  const gltf = readPackedMapJSON(bytes);
  const oldSize = bytes.readUInt32LE(12);
  if (bytes.readUInt32LE(8) !== bytes.length || oldSize % 4 !== 0) throw Error('Invalid binary glTF container');
  const scene = gltf.scenes?.[gltf.scene ?? 0];
  if (!scene || (scene.nodes != null && !Array.isArray(scene.nodes))) throw Error('Missing default GLB scene');
  const old = validateSeatAnchors(gltf);
  if (old.valid.length || old.invalid.length) throw Error('GLB already contains seat metadata; start from the unmarked packed export');
  if (declaration?.schemaVersion !== 1 || !Array.isArray(declaration.seats) || !declaration.seats.length) {
    throw Error('Expected a nonempty schemaVersion 1 seat anchor declaration');
  }
  const ids = new Set();
  for (const seat of declaration.seats) {
    if (typeof seat?.id !== 'string' || !seatId.test(seat.id) || ids.has(seat.id) || !poses.has(seat.pose) ||
        !finiteVector(seat.translation, 3) || !finiteVector(seat.rotation, 4) ||
        Math.abs(Math.hypot(...seat.rotation) - 1) > .0001) {
      throw Error('Invalid or duplicate seat declaration: ' + seat?.id);
    }
    ids.add(seat.id);
  }

  gltf.nodes ??= [];
  scene.nodes ??= [];
  for (const {id, pose, translation, rotation} of declaration.seats) {
    scene.nodes.push(gltf.nodes.length);
    gltf.nodes.push({name: id, translation, rotation, extras: {nis_id: id, nis_pose: pose}});
  }
  const json = Buffer.from(JSON.stringify(gltf));
  const paddedSize = Math.ceil(json.length / 4) * 4;
  const padded = Buffer.alloc(paddedSize, 0x20);
  json.copy(padded);
  const header = Buffer.from(bytes.subarray(0, 20));
  header.writeUInt32LE(bytes.length - oldSize + paddedSize, 8);
  header.writeUInt32LE(paddedSize, 12);
  return Buffer.concat([header, padded, bytes.subarray(20 + oldSize)]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [raw, sidecar, target, ...rest] = process.argv.slice(2);
    if (!raw || !sidecar || !target || rest.length) throw Error('Usage: node tools/embed_seat_anchors.mjs <packed-unmarked.glb> <seat-anchors.json> <new.glb>');
    const output = embedSeatAnchors(readFileSync(raw), JSON.parse(readFileSync(sidecar, 'utf8')));
    writeFileSync(target, output, {flag: 'wx'});
    console.log('Wrote seat anchors to', target);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
