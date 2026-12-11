import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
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
import {scanSchoolProps} from '../school-props.js';
import {describeSchool} from './export_arena_collision.js';
import {createArenaRoomRules} from '../room-arena.js';
import {createSchoolOperatorsRoomRules} from '../room-operators-school.js';
import {buildSchoolHuntArena, createArenaRaycast} from '../hunt-arena.js';
import {navigationURL, readArenaNavigation} from '../arena-navigation.js';
import {readOptionalMapCache, readSchoolInteractions, schoolInteractionsURL} from './school-map-cache.js';
import {loadMapCollision} from './check_map_geometry.js';
import {validateSchoolMap} from '../school-map.js';
import {buildSite} from './build-site.mjs';
import {openOperatorsCheckpoint} from './operators-lan-checkpoint.mjs';
import {isPrivateIPv4, lanPerfMeta, perfAccess} from '../perf-access.js';

await buildSite();

// Drop the trailing separator on both Windows (\) and POSIX (/): the path check below adds its own.
const dist = fileURLToPath(new URL('../dist/', import.meta.url)).replace(/[\\/]$/, '');
const map = validateSchoolMap(JSON.parse(await readFile(resolve(dist, 'school-map.json'), 'utf8')));
const geometryPath = resolve(dist, map.geometry.url);
const {hit, meshes, doors, sourceMeshes, compressedMap} = await prepareMap();

async function prepareMap() {
  const bytes = await readFile(geometryPath);
  if (bytes.length !== map.geometry.bytes || createHash('sha256').update(bytes).digest('hex') !== map.geometry.sha256) {
    throw new Error('LAN geometry does not match the school map manifest');
  }
  return {...await loadMapCollision(bytes, {extended: true}), compressedMap: gzipSync(bytes, {level: 2})};
}
let indexedHit;
const navigationHit = (...ray) => (indexedHit ??= createArenaRaycast(meshes))(...ray);
const [cachedArena, cachedInteractions] = await Promise.all([
  readOptionalMapCache(resolve(dist, navigationURL(map)), data => readArenaNavigation(data, map, navigationHit)),
  readOptionalMapCache(resolve(dist, schoolInteractionsURL(map)), data => readSchoolInteractions(data, map)),
]);
const arena = cachedArena ?? buildSchoolHuntArena(map, navigationHit).arena;
const interactions = cachedInteractions ?? describeSchool({meshes, doors, hit, sourceMeshes});
const rules = {
  hunt: createArenaRoomRules('hunt', arena, hit, interactions, {
    playtestHuntImpacts: !process.env.NIS_DEV_ROOM_SOCKET_URL && process.env.NIS_PLAYTEST_HUNT_IMPACTS === '1',
  }),
  chaos: createArenaRoomRules('chaos', arena, hit, interactions, {
    playtestMimic: !process.env.NIS_DEV_ROOM_SOCKET_URL && process.env.NIS_PLAYTEST_MIMIC === '1',
  }),
  seek: createArenaRoomRules('seek', arena, hit, interactions),
};
const modes = Object.fromEntries(Object.entries(rules).filter(([id]) => gameModes[id]?.multiplayer));
const modeIds = Object.keys(modes);
const operatorsPreview = process.env.NIS_PLAYTEST_OPERATORS === '1' && !process.env.NIS_DEV_ROOM_SOCKET_URL;
const authoredFurniture = operatorsPreview && process.env.NIS_PLAYTEST_OPERATORS_FURNITURE === '1'
  ? scanSchoolProps(sourceMeshes).entries : undefined;
const checkpointPath = process.env.NIS_OPERATORS_LOCAL_CHECKPOINT;
if (checkpointPath && !authoredFurniture) {
  throw new Error('Local checkpointing requires both private Operators and furniture preview flags');
}
const editorial = operatorsPreview && process.env.NIS_PLAYTEST_OPERATORS_EDITORIAL === '1';
const playtestScary = editorial && process.env.NIS_PLAYTEST_OPERATORS_SCARY === '1';
const sessionHighlights = operatorsPreview && process.env.NIS_PLAYTEST_OPERATORS_HIGHLIGHTS === '1';
const hub = createRoomHub({mapVersion: map.version, modes: operatorsPreview
  ? {...modes, operators: createSchoolOperatorsRoomRules({arena, hit, interactions, authoredFurniture, editorial, playtestScary, sessionHighlights})} : modes,
  ...(checkpointPath && {now:Date.now})});
const saveOperators = checkpointPath && await openOperatorsCheckpoint(hub, checkpointPath, resolve(dist,'..'));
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
const interfaces = checkpointPath ? [] : Object.entries(networkInterfaces()).flatMap(([name, list]) =>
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
  if (!checkpointPath && preferred && ['localhost', '127.0.0.1'].includes(base.hostname)) base.hostname = preferred.address;
  return base;
}

const server = createServer(async (req, res) => {
  const url = localURL(req);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (!url) { res.writeHead(400).end(); return; }
  if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405).end(); return; }
  if (url.pathname === '/room-service.json') {
    const config = devRoomSocket
      ? {kind: 'online', socketURL: devRoomSocket}
      : {kind: 'lan', base: joinURL(url).origin, socketURL: 'ws://' + url.host + '/api/lan/socket'};
    res.writeHead(200, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
    return res.end(JSON.stringify({protocol: 1, modes: modeIds, listingURL: devRoomSocket ? '/rooms' : '/api/lan/rooms', ...(operatorsPreview ? {operatorsPreview: true} : {}), ...config}));
  }
  if (url.pathname === '/api/lan/rooms') {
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
  const invite = /^\/api\/lan\/invite\/([0-9A-F]{10})\.svg$/.exec(url.pathname);
  if (invite && hub.rooms.has(invite[1])) {
    const link = joinURL(url);
    link.searchParams.set('room', invite[1]);
    if (hub.rooms.get(invite[1]).mode === 'operators') link.searchParams.set('operators', '1');
    try {
      const svg = await QRCode.toString(link.href, {type: 'svg', width: 156, margin: 2});
      res.writeHead(200, {'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store'});
      return res.end(svg);
    } catch {
      return res.writeHead(500).end();
    }
  }
  if (sharePerf && (url.pathname === '/' || url.pathname === '/index.html')
      && isPrivateIPv4(url.hostname) && perfAccess(url.hostname, url.search, true)) {
    // Serve the opt-in page uncached and only on this already host-validated origin.
    // Other routes, the room protocol and the public static build remain unchanged.
    try {
      const index = await readFile(resolve(dist, 'index.html'), 'utf8');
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
const checkpointTimer = saveOperators && setInterval(() => {
  saveOperators().catch(error=>console.error('Local Operators checkpoint failed:',error.code ?? error.name));
},1000);
const pulses = setInterval(() => { for (const socket of sockets.clients) socket.pulse(); }, 12000);
server.on('close', () => { clearInterval(ticks); clearInterval(pulses); clearInterval(checkpointTimer); });
server.listen(httpPort, devRoomSocket || checkpointPath ? '127.0.0.1' : '0.0.0.0', () => {
  const port = server.address().port;
  const hostname = devRoomSocket || checkpointPath ? '127.0.0.1' : preferred?.address || '127.0.0.1';
  const link = 'http://' + hostname + ':' + port + '/';
  console.log('NIS Files · ' + (devRoomSocket || checkpointPath ? 'локальный тест игрового сервера' : 'общий Wi-Fi') + ' · ' + link);
  if (!devRoomSocket && !checkpointPath) for (const {address} of interfaces) console.log('  http://' + address + ':' + port + '/');
  if (sharePerf) for (const {address} of interfaces) {
    if (isPrivateIPv4(address)) console.log('  Профиль на доверенном Wi-Fi: http://' + address + ':' + port + '/?perf=1');
  }
  if (process.argv.includes('--open')) {
    const command = process.platform === 'darwin' ? ['open', link] : process.platform === 'win32'
      ? ['cmd.exe', '/d', '/c', 'start', '', link] : ['xdg-open', link];
    spawn(command[0], command.slice(1), {stdio: 'ignore'}).on('error', () => {});
  }
});
