import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const at = path => new URL(path, root);
const mapDir = 'dist/room-305/';
const asset = 'maps/school-dd9b24c8d628e0aa.glb';
const expected = 'dd9b24c8d628e0aac8775b1f3d6ed13881e957d46869c39babedc2abccd8f5da';
const expectedBytes = 18_557_200;
const target = at(mapDir + asset);

function checkGeometry(bytes) {
  if (bytes.length !== expectedBytes ||
      createHash('sha256').update(bytes).digest('hex') !== expected) {
    throw new Error('Room 305 Solo geometry hash or size does not match RC07');
  }
}

const manifest = JSON.parse(await readFile(at(mapDir + 'school-map.json')));
if (manifest.geometry.url !== asset ||
    manifest.geometry.sha256 !== expected ||
    manifest.geometry.bytes !== expectedBytes) {
  throw new Error('Room 305 Solo manifest does not match its geometry pin');
}

if (process.argv.includes('--check')) {
  checkGeometry(await readFile(target));
} else {
  // Assembly has no network inputs. Parts keep individually transferred Git
  // objects below the transport limit; only the verified full GLB is served.
  const parts = await Promise.all([0, 1].map(i =>
    readFile(at('preview-assets/room-305/school.glb.part' + i))));
  const glb = Buffer.concat(parts);
  checkGeometry(glb);
  await writeFile(target, glb);
}
console.log('Verified optional Room 305 Solo GLB (' + expected.slice(0, 16) + ').');
