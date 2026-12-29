// Author the small start images once (needs cwebp and ffmpeg; the outputs are committed).
// The site build only reads them, so it stays deterministic and dependency free.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {readStreamGlb} from './build-map-stream.mjs';

const root = resolve(process.argv[2] ?? '.'), out = join(root, 'preview-assets/v107-start');
const {geometry} = JSON.parse(await readFile(join(root, 'dist/room-305/school-v107.json')));
const maps = join(root, 'dist/room-305/maps/stream-' + geometry.sha256.slice(0, 16));
const core = await readFile(join(maps, (await readdir(maps)).find(name => /^core-.*\.glb$/.test(name))));
const {gltf, bin} = readStreamGlb(core), temporary = await mkdtemp(join(tmpdir(), 'nis-start-'));
const run = (command, args) => execFileSync(command, args, {stdio:'pipe'});
// Lossless keeps signs and masks crisp; photos and noise take a lossy preview.
function webp(source, target, {size, quality}) {
  const scaled = join(temporary, 'scaled.png');
  run('ffmpeg', ['-y', '-loglevel', 'error', '-i', source, '-vf', `scale='min(${size},iw)':-1:flags=area`, '-frames:v', '1', scaled]);
  run('cwebp', ['-quiet', '-m', '6', ...(quality ? ['-q', String(quality), '-alpha_q', '90'] : ['-lossless', '-exact']), scaled, '-o', target]);
}
let total = 0;
for (const image of gltf.images) {
  const view = gltf.bufferViews[image.bufferView], data = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
  const id = createHash('sha256').update(data).digest('hex').slice(0, 24), source = join(temporary, 'source.' + image.mimeType.split('/')[1]);
  await writeFile(source, data);
  webp(source, join(out, 'image-' + id + '.webp'), {size:/values_panel/.test(image.name) ? 256 : 96, quality:70});
}
const base = join(root, 'dist/room-305/');
for (const level of ['f1', 'f2', 'f3']) webp(base + `v107/floor-light-${level}.png`, join(out, `floor-light-${level}.webp`), {size:400, quality:86});
webp(base + 'v107/night-panels.png', join(out, 'night-panels.webp'), {size:960, quality:80});
for (const name of (await readdir(base)).filter(name => /^albedo-.*\.jpg$/.test(name))) webp(base + name, join(out, name.replace('.jpg', '.webp')), {size:256, quality:62});
for (const name of (await readdir(base + 'v91')).filter(name => name.endsWith('.webp'))) webp(base + 'v91/' + name, join(out, 'v91-' + name), {size:256, quality:58});
for (const name of await readdir(out)) { const bytes = (await readFile(join(out, name))).length; total += bytes; if (!name.startsWith('image-')) console.log(name, bytes); }
await rm(temporary, {recursive:true});
console.log('Start previews', total, 'bytes');
