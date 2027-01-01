import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {buildZoneArena} from './arena-zones.js';
import {createReadStream} from 'node:fs';
import {readFile, stat} from 'node:fs/promises';
import {networkInterfaces} from 'node:os';
import {extname, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {gzipSync} from 'node:zlib';
import {WebSocketServer} from 'ws';
import QRCode from 'qrcode';
import {createRoomMessageHandler, roomMessageLimit} from '../room-socket.js';
import {createRoomHub, snapshotInterval} from '../room-hub.js';
import {gameModes} from '../game-modes.js';
import {listableRoom} from '../room-directory.js';
import {readRoomService} from '../room-service.js';
import {buildAuthorityNavigation, describeSchool, readArenaMap} from './export_arena_collision.js';
import {createArenaRoomRules} from '../room-arena.js';
import {createSchoolOperatorsRoomRules} from '../room-operators-school.js';
import {buildSchoolHuntArena, createArenaRaycast} from '../hunt-arena.js';
import {navigationURL, readArenaNavigation, makeArenaNavigation} from '../arena-navigation.js';
import {readOptionalMapCache, readSchoolInteractions, schoolInteractionsURL} from './school-map-cache.js';
import {loadMapCollision} from './check_map_geometry.js';
import {fitLegacyDoors} from './legacy-room-doors.js';
import {buildSite} from './build-site.mjs';
import {buildLivingLanding} from './build-living-landing.mjs';
import {isPrivateIPv4, lanPerfDocument, lanPerfMeta, perfAccess} from '../perf-access.js';

const v108 = process.argv.includes('--v108');
const rc07 = process.argv.includes('--rc07') && !v108;
const currentSchool = rc07 || v108;
const zones = process.argv.includes('--zones');
if (zones && process.env.NIS_DEV_ROOM_SOCKET_URL) throw Error('--zones requires the local full-collision server');
const loopback = process.argv.includes('--loopback');
const playtestCircuit = loopback && !process.env.NIS_DEV_ROOM_SOCKET_URL &&
  process.env.NIS_PLAYTEST_RECOVERY_W4 === '1';
const playtestAssignment = playtestCircuit && rc07;
await buildSite();
if (currentSchool) {
  await import('./build-room305-preview.mjs');
  // The game landing links directly to the current map; serve it only when
  // the corresponding RC07 entry was actually built. Keep the LAN root and
  // invite routes unchanged for both current and classic clients.
  await buildLivingLanding();
}

// Drop the trailing separator on both Windows (\) and POSIX (/): the path check below adds its own.
const dist = fileURLToPath(new URL('../dist/', import.meta.url)).replace(/[\\/]$/, '');
const {map, hit, meshes, doors, sourceMeshes, compressedMap} = await prepareMap();
const geometryPath = resolve(dist, currentSchool ? 'room-305' : '.', map.geometry.url);

async function prepareMap() {
  const {map, bytes} = await readArenaMap(rc07, v108);
  return {map, ...await loadMapCollision(bytes, {extended:true,room305:currentSchool,rc07,shut:map.shutDoors}), compressedMap: gzipSync(bytes, {level:2})};
}
let indexedHit;
const navigationHit = (...ray) => (indexedHit ??= createArenaRaycast(meshes))(...ray);
const [cachedArena, cachedInteractions] = currentSchool ? [] : await Promise.all([
  readOptionalMapCache(resolve(dist, navigationURL(map)), data => readArenaNavigation(data, map, navigationHit)),
  readOptionalMapCache(resolve(dist, schoolInteractionsURL(map)), data => readSchoolInteractions(data, map)),
]);
const classicArena = cachedArena ?? (currentSchool
  ? buildAuthorityNavigation(map,{meshes,doors},rc07,v108).arena : buildSchoolHuntArena(map,navigationHit).arena);
const arena = zones ? buildZoneArena(map, classicArena, meshes, doors) : classicArena;
// A LAN-only, content-addressed graph. Never replace the public map, pre-built
// browser sidecars, clipped Worker collision or the solo navigation profile.
const zoneBytes = zones ? Buffer.from(JSON.stringify(makeArenaNavigation(map, arena, arena.first.position))) : null;
const zoneRevision = zones ? createHash('sha256').update(zoneBytes).digest('hex') : undefined;
const zoneGzip = zones ? gzipSync(zoneBytes, {level: 2}) : null;
const interactions = fitLegacyDoors(map, cachedInteractions ?? describeSchool({meshes, doors, hit, sourceMeshes}), doors);
const playtestSearch = !process.env.NIS_DEV_ROOM_SOCKET_URL && process.env.NIS_PLAYTEST_SEEK_SEARCH === '1';
const playtestStations = !process.env.NIS_DEV_ROOM_SOCKET_URL && process.env.NIS_PLAYTEST_STATIONS === '1';
const rules = {
  hunt: createArenaRoomRules('hunt', arena, hit, interactions, {playtestStations}),
  chaos: createArenaRoomRules('chaos', arena, hit, interactions, {
    playtestCircuit,
    playtestMimic: !process.env.NIS_DEV_ROOM_SOCKET_URL && process.env.NIS_PLAYTEST_MIMIC === '1',
  }),
  seek: createArenaRoomRules('seek', arena, hit, interactions, {playtestSearch}),
};
const modes = Object.fromEntries(Object.entries(rules).filter(([id]) => gameModes[id]?.multiplayer));
const modeIds = [...Object.keys(modes), 'operators'];
const hub = createRoomHub({mapVersion: map.version, zoneRevision, playtestCircuit, playtestAssignment, modes: {
  ...modes, operators: createSchoolOperatorsRoomRules({arena, hit, interactions, map, operatorsAssignment:playtestAssignment || v108}),
}});

const httpPort = Number(process.env.NIS_LAN_PORT || 4682);
if (!Number.isInteger(httpPort) || httpPort < 0 || httpPort > 65535) {
  throw new Error('NIS_LAN_PORT must contain a valid port number');
}
const devRoomSocket = process.env.NIS_DEV_ROOM_SOCKET_URL;
const sharePerf = !devRoomSocket && process.argv.includes('--perf-lan');
if (devRoomSocket) {
  const testService = readRoomService({protocol: 1, kind: 'online', socketURL: devRoomSocket, modes: modeIds}, 'http://127.0.0.1');
  if (!testService?.localPreview) throw new Error('NIS_DEV_ROOM_SOCKET_URL must name a loopback WebSocket endpoint');
}
// Loopback-only testing does not need access to the host's interface list.
const interfaces = loopback ? [] : Object.entries(networkInterfaces()).flatMap(([name, list]) =>
  list.filter(info => !info.internal && info.family === 'IPv4').map(({address}) => ({name, address}))
);
const preferred = interfaces.find(info => /^(en0|wlan|wi-fi|wireless)/i.test(info.name)) ?? interfaces[0];
const hosts = new Set(['localhost', '127.0.0.1', ...interfaces.map(info => info.address)]);
const types = {
  '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript',
  '.glb': 'model/gltf-binary', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.hdr': 'application/octet-stream',
};

function localURL(req) {
  if (!req.headers.host || !req.url?.startsWith('/')) return null;
  try {
    const origin = new URL('http://' + req.headers.host);
    if (!hosts.has(origin.hostname) || Number(origin.port || 80) !== server.address().port) return null;
    const url = new URL(req.url, origin);
    return url.origin === origin.origin ? url : null;
  } catch { return null; }
}

function acceptsGzip(header) {
  return String(header ?? '').split(',').some(encoding => {
    const [name, ...parameters] = encoding.toLowerCase().trim().split(';');
    return name.trim() === 'gzip' && !parameters.some(part => /^\s*q\s*=\s*0(?:\.0*)?\s*$/.test(part));
  });
}

function joinURL(url) {
  const base = new URL('/', url);
  if (preferred && ['localhost', '127.0.0.1'].includes(base.hostname)) base.hostname = preferred.address;
  return base;
}

const server = createServer(async (req, res) => {
  const url = localURL(req);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (!url) { res.writeHead(400).end(); return; }
  if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405).end(); return; }
  if (zones && url.pathname === '/api/lan/navigation/' + zoneRevision) {
    const gzip = acceptsGzip(req.headers['accept-encoding']);
    const body = gzip ? zoneGzip : zoneBytes;
    res.writeHead(200, {'Content-Type': 'application/json', 'Cache-Control': 'no-store',
      'Content-Length': body.length, 'X-Nis-Zones': zoneRevision, 'Vary': 'Accept-Encoding',
      ...(gzip ? {'Content-Encoding': 'gzip'} : {})});
    return res.end(req.method === 'HEAD' ? undefined : body);
  }
  if (url.pathname === '/room-service.json') {
    const config = devRoomSocket
      ? {kind: 'online', socketURL: devRoomSocket}
      : {kind: 'lan', ...(playtestSearch ? {seekSearch:true} : {}), ...(playtestStations ? {huntSteps:true} : {}), ...(playtestCircuit ? {chaosCircuit:true} : {}),
        ...(playtestAssignment ? {operatorsAssignment:true} : {}), base: joinURL(url).origin, socketURL: 'ws://' + url.host + '/api/lan/socket'};
    res.writeHead(200, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
    return res.end(JSON.stringify({protocol: 1, modes: modeIds, zoneRevision, listingURL: devRoomSocket ? '/rooms' : '/api/lan/rooms', ...config}));
  }
  if (url.pathname === '/api/lan/rooms') {
    if (url.searchParams.get('capabilities') === '1') {
      const data = {operators:1, mapVersion:map.version, mapVersions:[map.version]};
      if (url.searchParams.has('room')) data.roomMapVersion = hub.rooms.has(url.searchParams.get('room')) ? map.version : null;
      res.writeHead(200, {'Content-Type':'application/json', 'Cache-Control':'no-store'});
      return res.end(JSON.stringify(data));
    }
    const mode = url.searchParams.get('mode');
    const rooms = [...hub.rooms.values()].filter(room => room.public && (!mode || room.mode === mode))
      .map(listableRoom).filter(Boolean).sort((a, b) => b.players - a.players);
    res.writeHead(200, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
    return res.end(JSON.stringify({rooms}));
  }
  if (url.pathname === '/api/lan/config') {
    res.writeHead(200, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
    return res.end(JSON.stringify({protocol: 1, base: joinURL(url).origin, modes: modeIds}));
  }
  const invite = /^\/api\/lan\/invite\/([A-Z0-9]{5}|[0-9A-F]{10})\.svg$/.exec(url.pathname);
  if (invite && hub.rooms.has(invite[1])) {
    const link = joinURL(url);
    link.searchParams.set('room', invite[1]);
    try {
      const svg = await QRCode.toString(link.href, {type: 'svg', width: 156, margin: 2});
      res.writeHead(200, {'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store'});
      return res.end(svg);
    } catch {
      return res.writeHead(500).end();
    }
  }
  const perfPage = sharePerf && lanPerfDocument(url.pathname, rc07);
  if (perfPage && isPrivateIPv4(url.hostname) && perfAccess(url.hostname, url.search, true)) {
    // Serve the opt-in page uncached and only on this already host-validated origin.
    // Other routes, the room protocol and the public static build remain unchanged.
    try {
      const index = await readFile(resolve(dist, perfPage), 'utf8');
      const html = index.replace('<head>', '<head>\n' + lanPerfMeta);
      res.writeHead(200, {'Content-Type': types['.html'], 'Cache-Control': 'no-store',
        'Content-Length': Buffer.byteLength(html)});
      return res.end(req.method === 'HEAD' ? undefined : html);
    } catch { return res.writeHead(500).end(); }
  }
  try {
    const file = resolve(dist, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(dist + sep)) { res.writeHead(404).end(); return; }
    const details = await stat(file);
    if (!details.isFile()) { res.writeHead(404).end(); return; }
    const schoolGeometry = file === geometryPath;
    const gzip = schoolGeometry && acceptsGzip(req.headers['accept-encoding']);
    const variant = gzip ? '-gzip' : '';
    const etag = '"' + details.size.toString(16) + '-' + Math.floor(details.mtimeMs).toString(16) + variant + '"';
    const headers = {
      'Content-Type': types[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': file.startsWith(dist + sep + 'maps' + sep) ? 'public,max-age=86400,immutable' : 'no-cache',
      'ETag': etag,
    };
    if (schoolGeometry) {
      headers.Vary = 'Accept-Encoding';
      headers['X-File-Size'] = details.size;
    }
    if (gzip) headers['Content-Encoding'] = 'gzip';
    if (req.headers['if-none-match'] === etag) return res.writeHead(304, headers).end();
    res.writeHead(200, {...headers, 'Content-Length': gzip ? compressedMap.length : details.size});
    if (req.method === 'HEAD') return res.end();
    if (gzip) return res.end(compressedMap);
    const stream = createReadStream(file);
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  } catch { res.writeHead(404).end(); }
});

const sockets = new WebSocketServer({noServer: true, maxPayload: roomMessageLimit, perMessageDeflate: false});
server.on('upgrade', (req, socket, head) => {
  const url = localURL(req);
  if (!url || url.pathname !== '/api/lan/socket' || req.headers.origin !== url.origin || sockets.clients.size >= 180) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return;
  }
  sockets.handleUpgrade(req, socket, head, ws => sockets.emit('connection', ws));
});
sockets.on('connection', socket => {
  let alive = true;
  const receive = createRoomMessageHandler(hub, socket);
  const connectionTimeout = setTimeout(() => socket.close(1008, 'join timeout'), 10_000);
  socket.pulse = () => {
    if (!alive) return socket.terminate();
    alive = false;
    socket.ping();
  };
  socket.on('pong', () => { alive = true; });
  socket.on('error', () => hub.drop(socket));
  socket.on('close', () => {
    clearTimeout(connectionTimeout);
    hub.drop(socket);
  });
  socket.on('message', (data, binary) => {
    alive = true;
    receive(binary ? null : data.toString());
    if (hub.hasClient(socket)) clearTimeout(connectionTimeout);
  });
});
const ticks = setInterval(() => hub.tick(), snapshotInterval);
const pulses = setInterval(() => { for (const socket of sockets.clients) socket.pulse(); }, 12000);
server.on('close', () => { clearInterval(ticks); clearInterval(pulses); });
server.listen(httpPort, devRoomSocket || loopback ? '127.0.0.1' : '0.0.0.0', () => {
  const port = server.address().port;
  const hostname = devRoomSocket || loopback ? '127.0.0.1' : preferred?.address || '127.0.0.1';
  const link = 'http://' + hostname + ':' + port + '/';
  console.log('NIS Files · ' + (devRoomSocket ? 'локальный тест игрового сервера' : 'общий Wi-Fi') + ' · ' + link);
  if (!devRoomSocket && !loopback) for (const {address} of interfaces) console.log('  http://' + address + ':' + port + '/');
  if (sharePerf) for (const {address} of interfaces) {
    if (isPrivateIPv4(address)) console.log('  Профиль на доверенном Wi-Fi: http://' + address + ':' + port + '/?perf=1');
  }
  if (process.argv.includes('--open')) {
    const command = process.platform === 'darwin' ? ['open', link] : process.platform === 'win32'
      ? ['cmd.exe', '/d', '/c', 'start', '', link] : ['xdg-open', link];
    spawn(command[0], command.slice(1), {stdio: 'ignore'}).on('error', () => {});
  }
});
