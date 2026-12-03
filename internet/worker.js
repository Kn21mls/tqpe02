import {DurableObject} from 'cloudflare:workers';
import {Buffer} from 'node:buffer';
import {createHash, randomBytes} from 'node:crypto';
import {Vector3} from 'three';
import {buildHuntArena} from '../hunt-arena.js';
import {createArenaRoomRules} from '../room-arena.js';
import {createRoomHub, roomCapacity, snapshotInterval} from '../room-hub.js';
import {createRoomMessageHandler} from '../room-socket.js';
import {validateSchoolMap} from '../school-map.js';
import {loadMapCollision} from '../tools/check_map_geometry.js';

function reject(status) {
  return new Response(null, {status});
}

function roomError(error) {
  const [client, server] = Object.values(new WebSocketPair());
  server.accept();
  server.send(JSON.stringify({type: 'error', error}));
  server.close(1000, 'admission');
  return new Response(null, {status: 101, webSocket: client});
}

const leaseMs = 120_000;
const maxRooms = 12;
const maxCreationsPerMinute = 24;
const directory = env => env.DIRECTORY.getByName('rooms');

// The index contains only opaque codes and expiry times. It never handles game frames.
export class RoomDirectory extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS creations(minute INTEGER PRIMARY KEY, total INTEGER NOT NULL)');
  }

  reserve() {
    const now = Date.now();
    const minute = Math.floor(now / 60_000);
    return this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM rooms WHERE expires <= ?', now);
      this.sql.exec('DELETE FROM creations WHERE minute <> ?', minute);
      if (this.sql.exec('SELECT COUNT(*) AS total FROM rooms').one().total >= maxRooms ||
          this.sql.exec('SELECT COALESCE(SUM(total), 0) AS total FROM creations').one().total >= maxCreationsPerMinute) return null;
      const code = randomBytes(5).toString('hex').toUpperCase();
      if (!this.sql.exec('INSERT OR IGNORE INTO rooms(code, expires) VALUES (?, ?)', code, now + leaseMs).rowsWritten) return null;
      this.sql.exec('INSERT INTO creations(minute, total) VALUES (?, 1) ON CONFLICT(minute) DO UPDATE SET total = total + 1', minute);
      return code;
    });
  }

  exists(code) {
    return this.sql.exec('SELECT 1 FROM rooms WHERE code = ? AND expires > ?', code, Date.now()).toArray().length > 0;
  }

  renew(code) {
    this.sql.exec('UPDATE rooms SET expires = ? WHERE code = ?', Date.now() + leaseMs, code);
  }

  release(code) {
    this.sql.exec('DELETE FROM rooms WHERE code = ?', code);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/socket') return reject(404);
    if (request.headers.get('Origin') !== env.CLIENT_ORIGIN) return reject(403);
    if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return reject(426);
    let code = url.searchParams.get('room');
    const create = code === null;
    if (create) {
      code = await directory(env).reserve();
      if (!code) return roomError('room-capacity');
    } else if (!/^[A-F0-9]{10}$/.test(code) || !await directory(env).exists(code)) {
      return roomError('room-unavailable');
    }
    // Construct the entire internal URL here. Only the allocator can open a creation socket.
    const internal = new URL(create ? '/create' : '/join', url.origin);
    internal.searchParams.set('room', code);
    return env.GAME.getByName(code).fetch(new Request(internal, request));
  },
};

export class GameAuthority extends DurableObject {
  #hubPromise;
  #connections = 0;
  #timer;
  #nextRenewal = 0;

  async #loadSchool(fixedRoomCode) {
    const manifestUrl = new URL('/school-map.json', this.env.MAP_ORIGIN);
    const manifestResponse = await fetch(manifestUrl);
    if (!manifestResponse.ok) throw new Error('Map manifest unavailable');
    const map = validateSchoolMap(await manifestResponse.json());
    const geometry = await fetch(new URL(map.geometry.url, manifestUrl));
    if (!geometry.ok) throw new Error('Map geometry unavailable');
    const bytes = Buffer.from(await geometry.arrayBuffer());
    if (bytes.length !== map.geometry.bytes || createHash('sha256').update(bytes).digest('hex') !== map.geometry.sha256) {
      throw new Error('Map geometry does not match manifest');
    }
    const {hit} = await loadMapCollision(bytes);
    const start = new Vector3().fromArray(map.spawns.find(spawn => spawn.id === map.defaultSpawnId).position);
    const floor = hit(start, new Vector3(0, -1, 0), 2.5);
    if (!floor) throw new Error('The map spawn has no floor');
    const arena = buildHuntArena(floor.point, hit);
    return createRoomHub({
      mapVersion: map.version,
      fixedRoomCode,
      modes: Object.fromEntries(['hunt', 'chaos', 'seek'].map(id => [id, createArenaRoomRules(id, arena, hit)])),
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    const code = url.searchParams.get('room');
    const create = url.pathname === '/create';
    if (!create && !this.#hubPromise) return roomError('room-unavailable');
    // Keep a few admissions available for reconnecting players even in a full lobby.
    if (this.#connections >= roomCapacity + 4) return roomError('room-capacity');
    this.#connections++;
    let hub;
    try {
      this.#hubPromise ??= this.ctx.blockConcurrencyWhile(() => this.#loadSchool(code)).catch(error => {
        this.#hubPromise = null;
        throw error;
      });
      hub = await this.#hubPromise;
    } catch (error) {
      this.#connections--;
      if (create) await directory(this.env).release(code);
      console.error('Game authority could not initialize', error);
      return roomError('room-server');
    }

    const [client, server] = Object.values(new WebSocketPair());
    const socket = {
      get readyState() { return server.readyState; },
      get bufferedAmount() { return server.bufferedAmount ?? 0; },
      send: text => server.send(text),
      close: (code, reason) => server.close(code, reason),
    };
    const receive = createRoomMessageHandler({
      receive(peer, message) {
        if (message?.type === 'enter' && (create ? message.code != null : message.code !== code)) {
          peer.send(JSON.stringify({type: 'error', error: 'room-unavailable'}));
          peer.close(1000, 'admission');
          return;
        }
        hub.receive(peer, message);
      },
    }, socket);
    const timeout = setTimeout(() => socket.close(1008, 'join timeout'), 10_000);
    let connected = true;
    const release = () => {
      if (!connected) return;
      connected = false;
      clearTimeout(timeout);
      hub.drop(socket);
      if (--this.#connections === 0) {
        clearInterval(this.#timer);
        this.#timer = null;
        if (!hub.rooms.get(code)?.players.size) this.ctx.waitUntil(directory(this.env).release(code));
      }
    };
    server.addEventListener('close', event => {
      release();
      server.close(event.code === 1000 ? 1000 : 1011);
    });
    server.addEventListener('error', release);
    server.addEventListener('message', event => {
      receive(event.data);
      if (hub.hasClient(socket)) clearTimeout(timeout);
    });
    server.accept();
    if (!this.#timer) {
      // Process reconnect expiry after a period without sockets before admitting a ticket.
      hub.tick();
      this.#timer = setInterval(() => {
        hub.tick();
        if (Date.now() >= this.#nextRenewal && hub.rooms.get(code)?.players.size) {
          this.#nextRenewal = Date.now() + leaseMs / 2;
          this.ctx.waitUntil(directory(this.env).renew(code));
        }
      }, snapshotInterval);
    }
    return new Response(null, {status: 101, webSocket: client});
  }
}
