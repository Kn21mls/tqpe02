import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {WebSocketServer} from 'ws';
import {createRoomHub} from '../room-hub.js';
import {createRoomMessageHandler, roomMessageLimit} from '../room-socket.js';
import {createOperatorsRoomRules} from '../room-operators.js';

// Private, loopback-only gameplay sandbox. Not listed by public game services.
const files = new Map([
  ['/', ['text/html', './operators-lab.html']],
  ['/operators-lab.js', ['text/javascript', './operators-lab.js']],
  ['/operators-round.js', ['text/javascript', '../operators-round.js']],
]);
const server = createServer(async (req, res) => {
  let path;
  try { path = new URL(req.url, 'http://127.0.0.1').pathname; } catch { return res.writeHead(400).end(); }
  if (req.method !== 'GET' || !files.has(path)) return res.writeHead(404).end();
  const [type, file] = files.get(path);
  try {
    const bytes = await readFile(new URL(file, import.meta.url));
    res.writeHead(200, {'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}).end(bytes);
  } catch { res.writeHead(500).end(); }
});
const wss = new WebSocketServer({noServer:true, maxPayload:roomMessageLimit});
const version = 'f'.repeat(64);
const clampBox = (x, z) => Number.isFinite(x) && Number.isFinite(z) && Math.abs(x) <= 8 && Math.abs(z) <= 8;
const rules = createOperatorsRoomRules({
  // Single empty lab area intentionally has no school walls.
  visible: (a, b) => clampBox(a[0], a[2]) && clampBox(b[0], b[2]),
  cameraPose: ([x, y, z, yaw]) => clampBox(x, z) && y === 0 ? [x, 1.6, z, yaw] : null,
});
const hub = createRoomHub({mapVersion: version, modes:{operators:rules}});
server.on('upgrade', (req, socket, head) => {
  if (req.url !== '/socket' || req.headers.origin !== 'http://127.0.0.1:' + server.address().port) return socket.destroy();
  wss.handleUpgrade(req, socket, head, peer => {
    const receive = createRoomMessageHandler(hub, peer);
    peer.on('error', () => {});
    peer.on('message', (buffer, binary) => { if (!binary) receive(buffer.toString()); });
    peer.on('close', () => hub.drop(peer));
  });
});
setInterval(() => {
  hub.tick();
  for (const room of hub.rooms.values()) {
    if (room.game.phase === 'filming') rules.signal(room, 'anomaly', [0, 1.6, -5], performance.now());
  }
}, 50).unref();
server.listen(Number(process.env.NIS_OPERATORS_LAB_PORT ?? 4689), '127.0.0.1', () =>
  console.log('Operators lab: http://127.0.0.1:' + server.address().port));
