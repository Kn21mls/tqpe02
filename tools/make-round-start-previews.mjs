// Author small pictures for the network map once (needs cwebp and ffmpeg; the
// outputs are committed). Pictures shared with v101 already have their preview.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {readStreamGlb} from './build-map-stream.mjs';

const root = resolve(process.argv[2] ?? '.'), out = join(root, 'preview-assets/round-start');
const maps = join(root, 'dist/room-305/maps');
const manifest = JSON.parse(await readFile(join(maps, 'stream-v1-dd9b24c8d628e0aa.json')));
const {gltf, bin} = readStreamGlb(await readFile(join(root, 'dist/room-305', manifest.core.url)));
const shared = new Set(await readdir(join(root, 'preview-assets/v101-start')));
const temporary = await mkdtemp(join(tmpdir(), 'nis-round-'));
await mkdir(out, {recursive:true});
let total = 0;
for (const image of gltf.images) {
  const view = gltf.bufferViews[image.bufferView], data = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
  const name = 'image-' + createHash('sha256').update(data).digest('hex').slice(0, 24) + '.webp';
  if (shared.has(name)) continue;
  const source = join(temporary, 'source.' + image.mimeType.split('/')[1]), scaled = join(temporary, 'scaled.png');
  await writeFile(source, data);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', source, '-vf', "scale='min(96,iw)':-1:flags=area", '-frames:v', '1', scaled], {stdio:'pipe'});
  execFileSync('cwebp', ['-quiet', '-m', '6', '-q', '70', '-alpha_q', '90', scaled, '-o', join(out, name)], {stdio:'pipe'});
  total += (await readFile(join(out, name))).length;
}
await rm(temporary, {recursive:true});
console.log('Round previews', (await readdir(out)).length, 'files', total, 'bytes');
