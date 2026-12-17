// Optional build-time check of the existing Worker, never a routing switch.
// Ordinary and preview builds do not contact the Worker. The Godot client
// repeats the current-map checks against the service before any room admission.
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {currentRoomMap} from '../room-map-version.js';

const LIVE_SOCKET = 'wss://nis-files-rooms.nis-files-game.workers.dev/socket';
const LIVE_ORIGIN = 'https://nis-files-rooms.nis-files-game.workers.dev';
const PUBLIC_ORIGINS = ['https://nisfiles.vercel.app', 'https://tqpe02.vercel.app'];

async function verifyGodotWorker(origin, request) {
  const failure = message => new Error('Godot rooms: ' + origin + ' · ' + message);
  let response;
  try {
    response = await request(LIVE_ORIGIN + '/rooms?capabilities=1', {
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
    throw failure('Godot-only current-map authority and Operators are required');
  }
}

export async function godotRoomConfig(config, env, request = fetch) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('Godot rooms: expected a room-service.json object');
  }
  if (Object.hasOwn(config, 'godotSocketURL')) {
    throw new Error('Godot rooms: this rollout uses the existing Worker, not an override');
  }
  if (env.VERCEL_ENV !== 'production' || env.NIS_GODOT_PUBLIC_ROOMS !== '1') return config;
  if (config.protocol !== 1 || config.kind !== 'online' ||
      config.socketURL !== LIVE_SOCKET || config.listingURL !== '/rooms') {
    throw new Error('Godot rooms: expected the unchanged existing room service');
  }
  const pin = JSON.parse(await readFile(new URL('../internet/assets/pin-rc07.json', import.meta.url), 'utf8'));
  if (pin.version !== currentRoomMap) throw new Error('Godot rooms: current map and worker pin disagree');
  await Promise.all(PUBLIC_ORIGINS.map(origin => verifyGodotWorker(origin, request)));
  return config;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = new URL('../dist/room-service.json', import.meta.url);
  const config = JSON.parse(await readFile(path, 'utf8'));
  await godotRoomConfig(config, process.env);
  console.log(process.env.VERCEL_ENV === 'production' && process.env.NIS_GODOT_PUBLIC_ROOMS === '1' ?
    'Godot rooms: existing Worker readiness verified; site routing unchanged' :
    'Godot rooms: readiness probe skipped; site routing unchanged');
}
