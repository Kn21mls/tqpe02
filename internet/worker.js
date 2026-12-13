import {DurableObject} from 'cloudflare:workers';
import {createHash, randomBytes} from 'node:crypto';
import {readArenaCollision} from '../arena-collision.js';
import {createSchoolOperatorsRoomRules} from '../room-operators-school.js';
import pin from './assets/pin.json';
import {createArenaRoomRules} from '../room-arena.js';
import {createRoomHub, roomCapacity, snapshotInterval} from '../room-hub.js';
import {createRoomMessageHandler} from '../room-socket.js';
import {listableRoom} from '../room-directory.js';

let schoolCollision;
async function loadSchoolCollision(assets) {
  schoolCollision ??= (async () => {
    const response = await assets.fetch('https://assets.local/arena.bin.gz');
    if (!response.ok || !response.body) throw new Error('Arena collision asset is unavailable');
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
    const bytes = await new Response(stream).arrayBuffer();
    if (bytes.byteLength !== pin.bytes || createHash('sha256').update(new Uint8Array(bytes)).digest('hex') !== pin.sha256) {
      throw new Error('Arena collision does not match its pin');
    }
    return readArenaCollision(bytes, pin.version);
  })().catch(error => {
    schoolCollision = null;
    throw error;
  });
  return schoolCollision;
}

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
const allowsOrigin = (env, origin) => env.CLIENT_ORIGIN.split(',').some(value => value.trim() === origin);

// Only explicitly published invitations appear in this bounded index.
export class RoomDirectory extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS public_rooms(code TEXT PRIMARY KEY REFERENCES rooms(code) ON DELETE CASCADE)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS creations(minute INTEGER PRIMARY KEY, total INTEGER NOT NULL)');
  }

  reserve(published) {
    const now = Date.now();
    const minute = Math.floor(now / 60_000);
    return this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM rooms WHERE expires <= ?', now);
      this.sql.exec('DELETE FROM creations WHERE minute <> ?', minute);
      if (this.sql.exec('SELECT COUNT(*) AS total FROM rooms').one().total >= maxRooms ||
          this.sql.exec('SELECT COALESCE(SUM(total), 0) AS total FROM creations').one().total >= maxCreationsPerMinute) return null;
      const code = randomBytes(5).toString('hex').toUpperCase();
      if (!this.sql.exec('INSERT OR IGNORE INTO rooms(code, expires) VALUES (?, ?)', code, now + leaseMs).rowsWritten) return null;
      if (published) this.sql.exec('INSERT INTO public_rooms(code) VALUES (?)', code);
      this.sql.exec('INSERT INTO creations(minute, total) VALUES (?, 1) ON CONFLICT(minute) DO UPDATE SET total = total + 1', minute);
      return code;
    });
  }

  exists(code) {
    return this.sql.exec('SELECT 1 FROM rooms WHERE code = ? AND expires > ?', code, Date.now()).toArray().length > 0;
  }

  publicCodes() {
    return this.sql.exec('SELECT code FROM public_rooms JOIN rooms USING (code) WHERE expires > ?', Date.now())
      .toArray().map(row => row.code);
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
    if (url.pathname === '/rooms') {
      if (request.method !== 'GET') return reject(405);
      const origin = request.headers.get('Origin') ?? url.origin;
      if (!allowsOrigin(env, origin)) return reject(403);
      const headers = {'Access-Control-Allow-Origin': origin, 'Cache-Control': 'no-store', Vary: 'Origin'};
      if (url.searchParams.get('capabilities') === '1') {
        return Response.json({operators: 1}, {headers});
      }
      const mode = url.searchParams.get('mode');
      const capacity = url.searchParams.get('capacity');
      const codes = await directory(env).publicCodes();
      // The live authority knows about reservations, starts and restarts. A stale lease cannot advertise a dead match.
      const results = await Promise.allSettled(codes.map(code => env.GAME.getByName(code).listing(code)));
      const rooms = results.flatMap(result => {
        const r = result.status === 'fulfilled' && result.value;
        return r && (!mode || r.mode === mode) && (!capacity || String(r.capacity) === capacity) ? [r] : [];
      });
      rooms.sort((a, b) => b.players - a.players || a.code.localeCompare(b.code));
      return Response.json({rooms}, {headers});
    }
    if (url.pathname !== '/socket') return reject(404);
    if (!allowsOrigin(env, request.headers.get('Origin'))) return reject(403);
    if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return reject(426);
    let code = url.searchParams.get('room');
    const create = code === null;
    if (create) {
      code = await directory(env).reserve(url.searchParams.get('visibility') === 'public');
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
  #lastCheckpoint = 0;
  #checkpointPending;

  async alarm() {
    const pinned = await this.ctx.storage.get('checkpoint');
    if (!pinned) return;
    if (this.#connections > 0) {
      await this.ctx.storage.setAlarm(Date.now() + leaseMs);
      return;
    }
    await this.ctx.storage.delete('checkpoint');
    await directory(this.env).release(pinned.code);
  }

  async listing(code) {
    const hub = await this.#hubPromise;
    return listableRoom(hub?.rooms.get(code));
  }

  async #loadSchool(code) {
    // Each authority has its own rules and state. The verified geometry is
    // immutable and can be shared by rooms within an isolate.
    const {arena, hit, interactions} = await loadSchoolCollision(this.env.ARENA_ASSETS);
    const hub = createRoomHub({
      now: Date.now,
      mapVersion: pin.version,
      fixedRoomCode: code,
      modes: {
        ...Object.fromEntries(['hunt', 'chaos', 'seek'].map(id => [id, createArenaRoomRules(id, arena, hit, interactions)])),
        operators: createSchoolOperatorsRoomRules({arena, hit, interactions}),
      },
    });
    hub.restore(await this.ctx.storage.get('checkpoint'));
    return hub;
  }

  #save(hub, code, force = false) {
    const now = Date.now();
    if (this.#checkpointPending || (!force && now - this.#lastCheckpoint < 2000)) return;
    this.#lastCheckpoint = now;
    const state = hub.checkpoint(code);
    this.#checkpointPending = (state ? this.ctx.storage.put('checkpoint', state) : this.ctx.storage.delete('checkpoint'))
      .catch(error => console.error('Unable to save room checkpoint', error))
      .finally(() => {
        this.#checkpointPending = null;
        if (state && !hub.rooms.has(code)) this.#save(hub, code, true);
      });
    this.ctx.waitUntil(this.#checkpointPending);
  }

  async fetch(request) {
    const url = new URL(request.url);
    const code = url.searchParams.get('room');
    const create = url.pathname === '/create';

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

    if (!create && !hub.rooms.has(code)) {
      this.#connections--;
      await directory(this.env).release(code);
      return roomError('room-unavailable');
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
        this.#save(hub, code, true);
        if (!hub.rooms.get(code)?.players.size) this.ctx.waitUntil(directory(this.env).release(code));
      }
    };
    server.addEventListener('close', event => {
      release();
      server.close(event.code === 1000 ? 1000 : 1011);
    });
    server.addEventListener('error', release);
    server.addEventListener('message', event => {
      const admitted = hub.hasClient(socket);
      receive(event.data);
      if (!admitted && hub.hasClient(socket)) {
        clearTimeout(timeout);
        this.#save(hub, code, true);
      }
    });
    server.accept();
    if (!this.#timer) {
      // Process reconnect expiry after a period without sockets before admitting a ticket.
      hub.tick();
      this.#timer = setInterval(() => {
        hub.tick();
        if (hub.rooms.has(code)) this.#save(hub, code);
        if (Date.now() >= this.#nextRenewal && hub.rooms.get(code)?.players.size) {
          this.#nextRenewal = Date.now() + leaseMs / 2;
          this.ctx.waitUntil(Promise.all([
            directory(this.env).renew(code),
            this.ctx.storage.setAlarm(Date.now() + leaseMs),
          ]));
        }
      }, snapshotInterval);
    }
    return new Response(null, {status: 101, webSocket: client});
  }
}
