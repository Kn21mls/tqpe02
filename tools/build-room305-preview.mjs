import {createHash} from 'node:crypto';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';

import {partBytes} from '../rc07-transfer.js';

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

let glb;
if (process.argv.includes('--check')) {
  glb = await readFile(target);
  checkGeometry(glb);
} else {
  // Assembly has no network inputs. Parts keep individually transferred Git
  // objects below the transport limit; only the verified full GLB is served.
  const parts = await Promise.all([0, 1].map(i =>
    readFile(at('preview-assets/room-305/school.glb.part' + i))));
  glb = Buffer.concat(parts);
  checkGeometry(glb);
  await writeFile(target, glb);
}
console.log('Verified optional Room 305 Solo GLB (' + expected.slice(0, 16) + ').');

// Rebuild Solo from source, keeping the frozen _build available for rollback.
import {build} from 'esbuild';
import {mkdir} from 'node:fs/promises';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const check = process.argv.includes('--check');
async function emit(path, bytes) {
  if (check) {
    if (!bytes.equals(await readFile(path))) throw Error('Stale asset: ' + path);
  } else {
    await writeFile(path, bytes);
  }
}
async function emitParts(path, bytes) {
  // Hosts compress text only. Each piece also ships a gzip copy.
  await Promise.all(Array.from({length:Math.ceil(bytes.length/partBytes)}, async (_,i) => {
    const part = bytes.subarray(i*partBytes,(i+1)*partBytes);
    await emit(at(mapDir + path + '.part' + i),part);
    await emit(at(mapDir + path + '.part' + i + '.gz'),gzipSync(part, {level:9}));
  }));
}
await emitParts(asset,glb);
for (const folder of ['dist/characters/', mapDir + 'characters/']) {
  for (const name of await readdir(at(folder))) if (name.endsWith('.glb'))
    await emit(at(folder + name + '.gz'), gzipSync(await readFile(at(folder + name)), {level:9}));
}

// Keep Rapier's JS and the identical WASM in small separate resources.
// Guard the pinned upstream initializer so a package upgrade cannot silently alter it.
const rapier = await readFile(at('node_modules/@dimforge/rapier3d-compat/dist/rapier.mjs'),'utf8');
const inline = /oC\.toByteArray\("(AGFzbQ[A-Za-z0-9+/=]+)"\)\.buffer/;
const embedded = rapier.match(inline);
if (!embedded) throw Error('Unexpected Rapier initializer');
const wasm = Buffer.from(embedded[1],'base64');
const wasmUrl = 'maps/solo-physics-' + createHash('sha256').update(wasm).digest('hex').slice(0,16) + '.wasm';
await emitParts(wasmUrl,wasm);
const rapierPlugin = {
  name:'room-305-rapier',
  setup(bundle) {
    bundle.onLoad({filter:/[/\\]rapier3d-compat[/\\]dist[/\\]rapier[.]mjs$/}, () => ({
      contents:"import {readParts} from './rc07-transfer.js';\n" +
        rapier.replace(inline, '(yield readParts(' + JSON.stringify(wasmUrl) + ',' + wasm.length + ', undefined, {gzip:true})).buffer'),
      resolveDir:fileURLToPath(root),
      loader:'js',
    }));
  },
};
const result = await build({
  plugins:[rapierPlugin],
  absWorkingDir:fileURLToPath(root), entryPoints:['app.js'], outdir:mapDir+'_solo',
  bundle:true, splitting:true, format:'esm', minify:true, write:false, metafile:true,
  chunkNames:'chunks/[name]-[hash]', define:{NIS_RC07:'true', NIS_BUILD_IDENTITY:'null'}
});
for (const file of result.outputFiles) {
  if (process.argv.includes('--check')) {
    if (!(await readFile(file.path)).equals(file.contents)) throw Error('Stale Solo bundle: '+file.path);
  } else {
    await mkdir(dirname(file.path), {recursive:true});
    await writeFile(file.path,file.contents);
  }
}

// Same UI as the existing lobby. Relative gameplay assets stay pinned in
// this subdirectory, while shared lobby styling can be cached from root.
const lobbySource = await readFile(at('dist/index.html'), 'utf8');
const rc07Lobby = lobbySource.replace('<body>', '<body data-room-map="current">')
  .replace('href="room-console.css"', 'href="/room-console.css"')
  .replace('src="_build/app.js"', 'src="_solo/app.js"');
if (rc07Lobby === lobbySource || !rc07Lobby.includes('data-room-map="current"') ||
    !rc07Lobby.includes('src="_solo/app.js"')) throw Error('Cannot generate the RC07 lobby');
await emit(at(mapDir + 'online.html'), Buffer.from(rc07Lobby));

// Optional streamed view of the same verified RC07 source.
const {buildRC07Stream, buildSchoolStream} = await import('./build-map-stream.mjs');
await buildRC07Stream(fileURLToPath(root), {check});

// Only an explicitly enabled candidate build generates the geometry assets.
if (process.env.NIS_GEOMETRY_PILOT === '1') {
  const {buildRC07Geometry} = await import('./build-map-geometry.mjs');
  await buildRC07Geometry(fileURLToPath(root), {check});
  const {geometryIndexHash} = await import('../geometry-stream.js');
  const index = await readFile(at(mapDir + 'maps/geometry-v2-' + expected.slice(0,16) + '.json'));
  if (createHash('sha256').update(index).digest('hex') !== geometryIndexHash)
    throw Error('RC07 geometry manifest does not match the runtime pin');
}

const {buildV101Map} = await import('./build-v101-map.mjs');
const v101 = await buildV101Map({check});
await buildSchoolStream(fileURLToPath(root), {...v101, check, previewRoot:'preview-assets/v101-stream/'});
// The same core by importance: the building first, then furniture and decor.
const {buildV101Start} = await import('./build-v101-start.mjs');
await buildV101Start(fileURLToPath(root), {check});
// Hunt and rooms keep the pinned network map; its light copy opens a round sooner.
const {buildRoundStart} = await import('./build-round-start.mjs');
const round = await buildRoundStart(fileURLToPath(root), {check});

// What a first visit to Free Play needs before control, in order. The welcome
// page asks for it quietly while the visitor is still reading.
const start = JSON.parse(await readFile(at('school-start.json'), 'utf8'));
const {outputs} = result.metafile, early = new Set();
const follow = path => {
  if (early.has(path)) return;
  early.add(path);
  for (const {path:next, kind} of outputs[path].imports) if (kind === 'import-statement') follow(next);
};
for (const entry of ['app.js', 'tour.js', 'rc07.js', 'school-start.js']) {
  follow(Object.keys(outputs).find(path => outputs[path].entryPoint === entry));
}
await emit(at(mapDir + 'early.json'), Buffer.from(JSON.stringify([
  ...[...early].map(path => '/' + path.replace('dist/', '')),
  '/' + mapDir.replace('dist/', '') + 'characters/student-v3.glb.gz',
  '/' + mapDir.replace('dist/', '') + start.files[0].url,
])));
// A Hunt goes on with the round, the physics and the Hall Monitor.
early.clear();
for (const entry of ['app.js', 'tour.js', 'rc07.js', 'school-start.js', 'round-start.js', 'school-physics.js', 'room-stream.js']) {
  follow(Object.keys(outputs).find(path => outputs[path].entryPoint === entry));
}
const roundPlan = JSON.parse(await readFile(at('round-start.json'), 'utf8'));
await emit(at(mapDir + 'early-hunt.json'), Buffer.from(JSON.stringify([
  ...[...early].map(path => '/' + path.replace('dist/', '')),
  ...['characters/student-v3.glb.gz', start.files[0].url,
    ...Array.from({length:Math.ceil(wasm.length / partBytes)}, (_, i) => wasmUrl + '.part' + i + '.gz'),
    // The largest last: a player who leaves the menu halfway loses only that one.
    'characters/hall-monitor-v1.glb.gz', roundPlan.files[0].url].map(url => '/' + mapDir.replace('dist/', '') + url),
])));
