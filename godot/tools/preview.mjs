import {createReadStream} from 'node:fs';
import {realpath, stat} from 'node:fs/promises';
import {createServer, request} from 'node:http';
import {extname, resolve, sep} from 'node:path';
import {pipeline} from 'node:stream';
import {createGzip} from 'node:zlib';

const host = '127.0.0.1';
const port = Number(process.env.NIS_GODOT_PREVIEW_PORT ?? '4690');
if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid local Godot preview port');
const origin = `http://${host}:${port}`;
const lanOrigin = `http://${host}:4682`;
const socketPath = '/api/lan/socket';
const servicePath = '/room-service.json';
const roomsPath = '/api/lan/rooms';

if (!process.argv[2]) throw new Error('Usage: node godot/tools/preview.mjs <web-export-directory>');
const root = await realpath(process.argv[2]);
if (!(await stat(resolve(root, 'index.html'))).isFile()) throw new Error('Web export requires index.html');

const types = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'], ['.json', 'application/json'],
  ['.wasm', 'application/wasm'], ['.pck', 'application/octet-stream'],
  ['.png', 'image/png'], ['.webp', 'image/webp'], ['.svg', 'image/svg+xml'],
  ['.glb', 'model/gltf-binary'], ['.ico', 'image/x-icon'], ['.ogg', 'audio/ogg'],
  ['.mp3', 'audio/mpeg'], ['.woff2', 'font/woff2'], ['.webmanifest', 'application/manifest+json'],
]);
// Deferred world packs have compressed chunks inside and their exact bytes
// participate in the URL hash. Serve them identity-encoded and cache by hash;
// the normal engine shell/index still revalidate across versions.
const deferredWorldPack = /^\/rc07-(?:shared|solo)-([0-9a-f]{64})\.pck$/;
const compressible = new Set(['.html', '.css', '.js', '.json', '.wasm', '.pck', '.svg', '.webmanifest']);

function localURL(req) {
  if (req.headers.host !== `${host}:${port}` || !req.url?.startsWith('/')) return null;
  if (req.headers.origin !== undefined && req.headers.origin !== origin) return null;
  const url = new URL(req.url, origin);
  return url.origin === origin ? url : null;
}

function acceptsGzip(value = '') {
  const encodings = new Map(value.toLowerCase().split(',').map(token => {
    const [name, ...params] = token.split(';').map(part => part.trim());
    const quality = params.map(part => /^q\s*=\s*(.*)$/.exec(part)).find(Boolean);
    return [name, quality ? Number(quality[1]) : 1];
  }));
  return (encodings.get('gzip') ?? encodings.get('*') ?? 0) > 0;
}

async function sendFile(req, res, url) {
  let file;
  let details;
  try {
    const name = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    file = await realpath(resolve(root, `.${name}`));
    if (!file.startsWith(`${root}${sep}`)) return res.writeHead(404).end();
    details = await stat(file);
    if (!details.isFile()) return res.writeHead(404).end();
  } catch {
    return res.writeHead(404).end();
  }

  const extension = extname(file);
  const digest = deferredWorldPack.exec(url.pathname)?.[1];
  const vary = !digest && details.size >= 1024 && compressible.has(extension);
  const gzip = vary && acceptsGzip(req.headers['accept-encoding']);
  const etag = digest ? `"sha256-${digest}"` : `W/"${details.size.toString(16)}-${details.mtimeMs}-${gzip ? 'gzip' : 'identity'}"`;
  const headers = {
    'Content-Type': types.get(extension) ?? 'application/octet-stream',
    'Cache-Control': digest ? 'public, max-age=31536000, immutable' : 'no-cache',
    ETag: etag,
    ...(vary ? {Vary: 'Accept-Encoding'} : {}),
    ...(gzip ? {'Content-Encoding': 'gzip'} : {'Content-Length': details.size}),
  };
  const match = req.headers['if-none-match']?.split(',').map(tag => tag.trim().replace(/^W\//, ''));
  if (match?.includes('*') || match?.includes(etag.replace(/^W\//, ''))) return res.writeHead(304, headers).end();
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  const source = createReadStream(file);
  const stream = gzip ? [source, createGzip({level: 1}), res] : [source, res];
  pipeline(...stream, () => {});
}

async function sendLan(req, res, url) {
  const service = url.pathname === servicePath;
  try {
    const upstream = await fetch(new URL(url.pathname + url.search, lanOrigin), {
      method: service ? 'GET' : req.method,
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!upstream.ok) return res.writeHead(upstream.status, {'Cache-Control': 'no-store'}).end();
    const data = service || req.method !== 'HEAD' ? await upstream.json() : null;
    if (service) {
      data.base = origin;
      data.socketURL = `ws://${host}:${port}${socketPath}`;
      data.listingURL = roomsPath;
    }
    res.writeHead(200, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify(data));
  } catch {
    res.writeHead(502, {'Cache-Control': 'no-store'}).end();
  }
}

const server = createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  let url;
  try { url = localURL(req); } catch { /* Invalid request target. */ }
  if (!url) return res.writeHead(403).end();
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.writeHead(405, {Allow: 'GET, HEAD'}).end();
  }
  if (url.pathname === servicePath || url.pathname === roomsPath) return sendLan(req, res, url);
  if (url.pathname.startsWith('/api/')) return res.writeHead(404).end();
  return sendFile(req, res, url);
});

server.on('upgrade', (req, socket, head) => {
  let url;
  try { url = localURL(req); } catch { /* Invalid request target. */ }
  const upgrade = req.headers.upgrade?.toLowerCase();
  if (!url || url.pathname !== socketPath || url.search || req.method !== 'GET'
      || req.headers.origin !== origin || upgrade !== 'websocket') {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return;
  }

  const headers = {Connection: 'Upgrade', Upgrade: 'websocket', Origin: lanOrigin};
  for (const name of ['sec-websocket-key', 'sec-websocket-version', 'sec-websocket-protocol', 'sec-websocket-extensions']) {
    if (req.headers[name]) headers[name] = req.headers[name];
  }
  // The preview has already verified its browser origin. The upstream verifies its own origin independently.
  const upstream = request(new URL(socketPath, lanOrigin), {headers, timeout: 5000});
  upstream.on('upgrade', (response, peer, peerHead) => {
    const responseHeaders = [];
    for (let i = 0; i < response.rawHeaders.length; i += 2) {
      responseHeaders.push(`${response.rawHeaders[i]}: ${response.rawHeaders[i + 1]}`);
    }
    socket.write(`HTTP/1.1 101 Switching Protocols\r\n${responseHeaders.join('\r\n')}\r\n\r\n`);
    if (peerHead.length) socket.write(peerHead);
    if (head.length) peer.write(head);
    peer.on('error', () => socket.destroy());
    peer.on('close', () => socket.destroy());
    socket.on('close', () => peer.destroy());
    socket.pipe(peer).pipe(socket);
  });
  socket.on('error', () => upstream.destroy());
  socket.on('close', () => upstream.destroy());
  upstream.on('response', response => {
    response.resume();
    socket.end(`HTTP/1.1 ${response.statusCode} ${response.statusMessage}\r\nConnection: close\r\n\r\n`);
  });
  upstream.on('timeout', () => upstream.destroy(new Error('LAN upgrade timed out')));
  upstream.on('error', () => socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n'));
  upstream.end();
});

server.listen(port, host, () => console.log(`NIS Files Godot preview: ${origin}/`));
