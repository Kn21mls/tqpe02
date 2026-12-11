// Isolated Workerd restart test only; production Worker does not import this.
import {DurableObject} from 'cloudflare:workers';
import {createHash} from 'node:crypto';
import pin from './assets/pin.json';
import {readArenaCollision} from '../arena-collision.js';
import {createRoomHub, snapshotInterval} from '../room-hub.js';
import {createRoomMessageHandler} from '../room-socket.js';
import {createSchoolOperatorsRoomRules} from '../room-operators-school.js';

const code = 'A0010B020C';
function permitted(req, env) {
  const url = new URL(req.url);
  return env.OPERATORS_LOCAL_QA === '1' && url.hostname === '127.0.0.1' &&
    url.pathname === '/socket' && req.method === 'GET' &&
    req.headers.get('Origin') === url.origin && req.headers.get('Upgrade')?.toLowerCase() === 'websocket';
}
export default {
  fetch(req, env) {
    if (!permitted(req,env)) return new Response(null,{status:404});
    return env.OPS_TEST_ROOM.getByName('local-test').fetch(req);
  },
};

let collision;
function school(assets) {
  collision ??= (async () => {
    const response = await assets.fetch('https://assets.local/arena.bin.gz');
    if (!response.ok || !response.body) throw new Error('The test requires the pinned school arena pack');
    const bytes = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    if (bytes.byteLength !== pin.bytes || createHash('sha256').update(new Uint8Array(bytes)).digest('hex') !== pin.sha256) {
      throw new Error('Wrong arena pack for local Operators QA');
    }
    return readArenaCollision(bytes,pin.version);
  })();
  return collision;
}

export class LocalOperatorsQA extends DurableObject {
  #hub;
  #peers = 0;
  #timer;
  #lastSave = 0;
  #pending;
  async #start() {
    const {arena,hit,interactions} = await school(this.env.OPS_TEST_ASSETS);
    const hub = createRoomHub({
      mapVersion:pin.version, fixedRoomCode:code, now:Date.now,
      modes:{operators:createSchoolOperatorsRoomRules({arena,hit,interactions})},
    });
    const state = await this.ctx.storage.get('room');
    if (state?.game?.operatorsArchive) {
      const archive = state.game.operatorsArchive;
      const keys = (archive.clipIds ?? []).map(id=>'clip:'+id);
      const stored = keys.length ? await this.ctx.storage.get(keys) : new Map();
      archive.clips = keys.map(key=>stored.get(key));
      delete archive.clipIds;
    }
    if (state && !hub.restore(state)) throw new Error('Stored local Operators authority did not restore');
    return hub;
  }

  #save(hub) {
    this.#lastSave = Date.now();
    const state = hub.checkpoint(code);
    if (!state) return;
    // Atomically save header and each clip separately. The bounded clip
    // segments do not create an unbounded aggregate DO storage value.
    const archive = state.game.operatorsArchive;
    const values = {room:state};
    if (archive) {
      archive.clipIds = archive.clips.map(clip=>clip.id);
      for (const clip of archive.clips) values['clip:'+clip.id]=clip;
      delete archive.clips;
    }
    this.#pending = (this.#pending ?? Promise.resolve()).then(()=>this.ctx.storage.put(values));
    this.ctx.waitUntil(this.#pending);
  }

  async fetch(req) {
    if (!permitted(req,this.env)) return new Response(null,{status:404});
    const hub = await (this.#hub ??= this.#start());
    const [client,server] = Object.values(new WebSocketPair());
    server.accept();
    this.#peers++;
    this.#timer ??= setInterval(()=>{
      hub.tick();
      if (Date.now()-this.#lastSave > 1000) this.#save(hub);
    },snapshotInterval);
    const receive = createRoomMessageHandler(hub,server,Date.now);
    server.addEventListener('message', ({data})=>receive(data));
    server.addEventListener('close',()=>{
      hub.drop(server);
      if (--this.#peers === 0) { clearInterval(this.#timer); this.#timer=null; }
    });
    return new Response(null,{status:101,webSocket:client});
  }
}
