// Small distant previews for the v107 texture stream (needs ffmpeg; the outputs are committed).
// Run after tools/build-v107-map.mjs. The site build only reads and verifies them.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {preservedImages, readStreamGlb} from './build-map-stream.mjs';

const root = resolve(process.argv[2] ?? '.'), out = join(root, 'preview-assets/v107-stream');
const {geometry} = JSON.parse(await readFile(join(root, 'dist/room-305/school-v107.json')));
const source = await readFile(join(root, 'dist/room-305', geometry.url));
const sha = data => createHash('sha256').update(data).digest('hex');
if (sha(source) !== geometry.sha256) throw Error('Unexpected source geometry');
const {gltf, bin} = readStreamGlb(source), keep = preservedImages(gltf), images = {};
const run = (command, args, input) => execFileSync(command, args, {input, maxBuffer:1 << 26, stdio:['pipe', 'pipe', 'pipe']});
await mkdir(out, {recursive:true});
for (const [index, image] of gltf.images.entries()) {
  if (keep.has(index)) continue;
  const view = gltf.bufferViews[image.bufferView], data = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
  const digest = sha(data);
  if (images[digest]) continue;
  const [width, height, pixels] = String(run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,pix_fmt',
    '-of', 'csv=p=0:s=,', '-'], data)).trim().split(',').map(value => /^\d+$/.test(value) ? Number(value) : value)
    .sort((a, b) => (typeof a === 'string') - (typeof b === 'string'));
  const alpha = /rgba|bgra|ya8|yuva|pal8/.test(pixels), scale = Math.min(1, 128 / Math.max(width, height));
  const small = [width, height].map(size => Math.max(1, Math.round(size * scale)));
  const mip = run('ffmpeg', ['-v', 'error', '-i', '-', '-vf', `scale=${small.join(':')}:flags=lanczos`, '-pix_fmt', alpha ? 'rgba' : 'rgb24',
    '-compression_level', '9', '-pred', 'mixed', '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-'], data);
  await writeFile(join(out, `mip-${digest.slice(0, 24)}.png`), mip);
  images[digest] = {sha256:sha(mip), bytes:mip.length, width:small[0], height:small[1], sourceWidth:width, sourceHeight:height, alpha};
}
for (const name of await readdir(out)) {
  if (/^mip-/.test(name) && !Object.keys(images).some(digest => name === `mip-${digest.slice(0, 24)}.png`)) await rm(join(out, name));
}
const sorted = Object.fromEntries(Object.entries(images).sort(([a], [b]) => a < b ? -1 : 1));
await writeFile(join(out, 'mips.json'), JSON.stringify({version:1, sourceSha256:geometry.sha256, images:sorted}, null, 2) + '\n');
console.log('Prepared', Object.keys(images).length, 'mips:', Object.values(images).reduce((sum, item) => sum + item.bytes, 0), 'bytes');
