import {DurableObject} from 'cloudflare:workers';
import {createHash, randomBytes} from 'node:crypto';
import {readArenaCollisionStream} from '../arena-collision.js';
import {createSchoolOperatorsRoomRules} from '../room-operators-school.js';
import legacyPin from './assets/pin.json';
import rc07Pin from './assets/pin-rc07.json';
import rc07Map from '../dist/room-305/school-map.json';
import {createArenaRoomRules} from '../room-arena.js';
import {createRoomHub, roomCapacity, snapshotInterval} from '../room-hub.js';
import {createRoomMessageHandler} from '../room-socket.js';
import {listableRoom} from '../room-directory.js';

const buildingCollision = new Map(), previousCollision = new Map();
let latestCollision;
// Godot-only uses one collision map per deployment. A verified current-map
// room gets its own authority key; old room keys remain unchanged for rollback.
const godotOnly = env => env.GODOT_ROOMS_ONLY === '1';
const defaultMap = env => godotOnly(env) ? rc07Pin.version : legacyPin.version;
function roomMaps(env) {
  if (godotOnly(env)) return [rc07Pin.version];
  return env.RC07_ROOMS === '1' ? [legacyPin.version, rc07Pin.version] : [legacyPin.version];
}

function loadSchoolCollision(assets, version) {
  const pin = version === rc07Pin.version ? rc07Pin : version === legacyPin.version ? legacyPin : null;
  if (!pin) throw new Error('Unsupported arena collision map');
  const existing = latestCollision?.version === version ? latestCollision.value : previousCollision.get(version)?.deref();
  if (existing) return existing;
  if (!buildingCollision.has(version)) {
    const pending = (async () => {
      const path = pin === rc07Pin ? 'arena-rc07.bin.gz' : 'arena.bin.gz';
      const response = await assets.fetch('https://assets.local/' + path);
      if (!response.ok || !response.body) throw new Error('Arena collision asset is unavailable');
      const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
      const hash = createHash('sha256');
      return readArenaCollisionStream(stream, pin.bytes, pin.version,
        chunk => hash.update(chunk), () => hash.digest('hex') === pin.sha256);
    })().then(value => {
      // Keep one warm value and share older values only while a room has a
      // real owner. Do not retain both complete versions just for caching.
      latestCollision = {version, value};
      previousCollision.set(version, new WeakRef(value));
      return value;
    }).finally(() => buildingCollision.delete(version));
    buildingCollision.set(version, pending);
  }
  return buildingCollision.get(version);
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
const gameAuthority = (env, code, version) =>
  env.GAME.getByName(version === rc07Pin.version ? 'map:' + version + ':' + code : code);

const allowsOrigin = (env, origin) => env.CLIENT_ORIGIN.split(',').some(value => value.trim() === origin);

// Only explicitly published invitations appear in this bounded index.
export class RoomDirectory extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS public_rooms(code TEXT PRIMARY KEY REFERENCES rooms(code) ON DELETE CASCADE)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS creations(minute INTEGER PRIMARY KEY, total INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS room_maps(code TEXT PRIMARY KEY REFERENCES rooms(code) ON DELETE CASCADE, version TEXT NOT NULL)');
  }

  reserve(published, version = legacyPin.version) {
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
      if (version !== legacyPin.version) this.sql.exec('INSERT INTO room_maps(code, version) VALUES (?, ?)', code, version);
      this.sql.exec('INSERT INTO creations(minute, total) VALUES (?, 1) ON CONFLICT(minute) DO UPDATE SET total = total + 1', minute);
      return code;
    });
  }

  version(code) {
    const [record] = this.sql.exec(
      'SELECT room_maps.version FROM rooms LEFT JOIN room_maps USING (code) WHERE rooms.code = ? AND expires > ?',
      code, Date.now()).toArray();
    return record ? record.version ?? legacyPin.version : null;
  }

  // Keep the old RPC available across rollback of the same Worker.
  publicCodes() { return this.publicRooms().map(room => room.code); }

  publicRooms() {
    return this.sql.exec('SELECT rooms.code, room_maps.version FROM public_rooms JOIN rooms USING (code) ' +
      'LEFT JOIN room_maps USING (code) WHERE expires > ?', Date.now()).toArray()
      .map(row => ({code: row.code, version: row.version ?? legacyPin.version}));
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
        const details = {operators:1, mapVersion:defaultMap(env), mapVersions:roomMaps(env)};
        if (url.searchParams.has('room')) {
          const code = url.searchParams.get('room');
          details.roomMapVersion = /^[A-F0-9]{10}$/.test(code) ? await directory(env).version(code) : null;
        }
        return Response.json(details, {headers});
      }
      const mode = url.searchParams.get('mode');
      const capacity = url.searchParams.get('capacity');
      const maps = roomMaps(env);
      const allowed = (await directory(env).publicRooms()).filter(room => maps.includes(room.version));
      // Ask only the authority selected by the stored pin. Don't wake a
      // legacy object for a Godot room or restore an unsupported listing.
      const results = await Promise.allSettled(allowed.map(({code, version}) =>
        gameAuthority(env, code, version).listing(code)));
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
    const requested = url.searchParams.get('mapVersion');
    let version;
    if (create) {
      version = requested ?? defaultMap(env);
      if (!roomMaps(env).includes(version)) return roomError('room-version');
      code = await directory(env).reserve(url.searchParams.get('visibility') === 'public', version);
      if (!code) return roomError('room-capacity');
    } else {
      version = /^[A-F0-9]{10}$/.test(code) ? await directory(env).version(code) : null;
      if (!version) return roomError('room-unavailable');
      if (!roomMaps(env).includes(version) || (requested !== null && requested !== version)) return roomError('room-version');
    }
    // Construct the entire internal URL here. Only the allocator can open a creation socket.
    const internal = new URL(create ? '/create' : '/join', url.origin);
    internal.searchParams.set('room', code);
    internal.searchParams.set('mapVersion', version);
    return gameAuthority(env, code, version).fetch(new Request(internal, request));
  },
};

export class GameAuthority extends DurableObject {
  #hubPromise;
  #mapVersion;
  #collision;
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

  async #loadSchool(code, version) {
    // Each authority has its own rules and state. The verified geometry is
    // immutable and can be shared by rooms within an isolate.
    const godot = godotOnly(this.env);
    if (godot && (version !== rc07Pin.version || rc07Map.version !== version)) throw new Error('Godot map metadata and collision do not match');
    this.#collision = await loadSchoolCollision(this.env.ARENA_ASSETS, version);
    const {arena, hit, interactions} = this.#collision;
    const hub = createRoomHub({
      now: Date.now,
      mapVersion: version,
      fixedRoomCode: code,
      playtestCircuit: godot,
      playtestAssignment: godot,
      modes: {
        hunt: createArenaRoomRules('hunt', arena, hit, interactions, {playtestStations:godot}),
        chaos: createArenaRoomRules('chaos', arena, hit, interactions, {playtestCircuit:godot}),
        seek: createArenaRoomRules('seek', arena, hit, interactions, {playtestSearch:godot}),
        operators: createSchoolOperatorsRoomRules({arena, hit, interactions,
          map: godot ? rc07Map : undefined, operatorsAssignment:godot}),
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
    const version = url.searchParams.get('mapVersion') ?? defaultMap(this.env);
    if (this.#mapVersion && this.#mapVersion !== version) return roomError('room-version');
    this.#mapVersion = version;

    // Keep a few admissions available for reconnecting players even in a full lobby.
    if (this.#connections >= roomCapacity + 4) return roomError('room-capacity');
    this.#connections++;
    let hub;
    try {
      this.#hubPromise ??= this.ctx.blockConcurrencyWhile(() => this.#loadSchool(code, version)).catch(error => {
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
