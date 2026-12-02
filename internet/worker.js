import {DurableObject} from 'cloudflare:workers';
import {Buffer} from 'node:buffer';
import {createHash} from 'node:crypto';
import {Vector3} from 'three';
import {buildHuntArena} from '../hunt-arena.js';
import {createArenaRoomRules} from '../room-arena.js';
import {createRoomHub, snapshotInterval} from '../room-hub.js';
import {createRoomMessageHandler} from '../room-socket.js';
import {validateSchoolMap} from '../school-map.js';
import {loadMapCollision} from '../tools/check_map_geometry.js';

function reject(status) {
  return new Response(null, {status});
}

export default {
  fetch(request, env) {
    if (new URL(request.url).pathname !== '/socket') return reject(404);
    if (request.headers.get('Origin') !== env.CLIENT_ORIGIN) return reject(403);
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return reject(426);
    return env.GAME.get(env.GAME.idFromName('prototype')).fetch(request);
  },
};

export class GameAuthority extends DurableObject {
  #hubPromise;
  #connections = 0;
  #timer;

  async #loadSchool() {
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
      capacity: 2,
      modes: {hunt: createArenaRoomRules('hunt', arena, hit)},
    });
  }

  async fetch() {
    // Admission is deliberately limited to a pair in this development prototype.
    if (this.#connections >= 2) return reject(503);
    this.#connections++;
    let hub;
    try {
      this.#hubPromise ??= this.ctx.blockConcurrencyWhile(() => this.#loadSchool()).catch(error => {
        this.#hubPromise = null;
        throw error;
      });
      hub = await this.#hubPromise;
    } catch (error) {
      this.#connections--;
      console.error('Game authority could not initialize', error);
      return reject(503);
    }

    const [client, server] = Object.values(new WebSocketPair());
    const socket = {
      get readyState() { return server.readyState; },
      get bufferedAmount() { return server.bufferedAmount ?? 0; },
      send: text => server.send(text),
      close: (code, reason) => server.close(code, reason),
    };
    const receive = createRoomMessageHandler(hub, socket);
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
    this.#timer ??= setInterval(() => hub.tick(), snapshotInterval);
    return new Response(null, {status: 101, webSocket: client});
  }
}
