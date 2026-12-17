// Build-time switch for a separately deployed Godot authority, never a
// replacement for the classic socket. Ordinary and preview builds do no I/O
// to either Worker. The compiled Godot client repeats admission checks.
import {readFile, writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {currentRoomMap} from '../room-map-version.js';

const LEGACY_SOCKET = 'wss://nis-files-rooms.nis-files-game.workers.dev/socket';
const GODOT_ORIGIN = 'https://nis-files-rooms-rc07.nis-files-game.workers.dev';
const GODOT_SOCKET = 'wss://nis-files-rooms-rc07.nis-files-game.workers.dev/socket';
const PUBLIC_ORIGINS = ['https://nisfiles.vercel.app', 'https://tqpe02.vercel.app'];

async function verifyGodotWorker(origin, request) {
  const failure = message => new Error('Godot rooms: ' + origin + ' · ' + message);
  let response;
  try {
    response = await request(GODOT_ORIGIN + '/rooms?capabilities=1', {
      headers: {Origin: origin, Accept: 'application/json'},
      credentials: 'omit', cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
  } catch (cause) {
    throw new Error('Godot rooms: ' + origin + ' · capability request failed or timed out', {cause});
  }
  if (response.status !== 200 || response.redirected) throw failure('expected HTTP 200 without redirect');
  if (response.headers.get('access-control-allow-origin') !== origin) throw failure('wrong CORS origin');
  if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
    throw failure('capability response is not JSON');
  }
  let caps;
  try { caps = await response.json(); } catch { throw failure('invalid capability JSON'); }
  // The previous Worker can advertise Operators without advertising a map.
  // And a shared two-map deployment is not the isolated Godot profile.
  if (caps?.operators !== 1 || caps.mapVersion !== currentRoomMap ||
      !Array.isArray(caps.mapVersions) || caps.mapVersions.length !== 1 ||
      caps.mapVersions[0] !== currentRoomMap) {
    throw failure('isolated current-map authority and Operators are required');
  }
}

export async function godotRoomConfig(config, env, request = fetch) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('Godot rooms: expected a room-service.json object');
  }
  const {godotSocketURL: _old, ...legacy} = config;
  if (env.VERCEL_ENV !== 'production' || env.NIS_GODOT_PUBLIC_ROOMS !== '1') return legacy;
  if (legacy.protocol !== 1 || legacy.kind !== 'online' ||
      legacy.socketURL !== LEGACY_SOCKET || legacy.listingURL !== '/rooms') {
    throw new Error('Godot rooms: expected the unchanged legacy room service');
  }
  const pin = JSON.parse(await readFile(new URL('../internet/assets/pin-rc07.json', import.meta.url), 'utf8'));
  if (pin.version !== currentRoomMap) throw new Error('Godot rooms: current map and worker pin disagree');
  await Promise.all(PUBLIC_ORIGINS.map(origin => verifyGodotWorker(origin, request)));
  return {...legacy, godotSocketURL: GODOT_SOCKET};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = new URL('../dist/room-service.json', import.meta.url);
  const config = JSON.parse(await readFile(path, 'utf8'));
  const resolved = await godotRoomConfig(config, process.env);
  if (JSON.stringify(config) !== JSON.stringify(resolved)) {
    await writeFile(path, JSON.stringify(resolved, null, 2) + '\n');
  }
  console.log(resolved.godotSocketURL ? 'Godot rooms: isolated authority verified and enabled' :
    'Godot rooms: off; legacy service unchanged');
}
