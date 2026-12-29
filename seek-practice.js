import {readArenaNavigation} from './arena-navigation.js';
import {createArenaRoomRules} from './room-arena.js';
import {createRoomHub, snapshotInterval} from './room-hub.js';

// Seek alone: a room inside the page, with the rules of the online one. The
// others are ordinary players of that room. They run to a hiding place while
// the seeker waits, obey the same speed, walls and doors, and knock once.
export const practiceHiders = 5;
const runSpeed = 3.4;          // metres a second, below what the room allows
const longestRun = 40;         // what fits into the seeker's wait
const reach = .9;              // from the last step to the cover's entry

export function createSeekPractice({mapVersion, arena, hit, layout, hiders = practiceHiders,
  name = i => 'Bot ' + i, now = () => performance.now(), random = Math.random, timers = globalThis}) {
  const hub = createRoomHub({mapVersion, modes: {seek: createArenaRoomRules('seek', arena, hit, layout)}, now});
  const places = findPlaces(arena, layout.covers);
  let bots = [], code, human, plannedRound = 0, timer;

  function join() {
    bots = Array.from({length: hiders}, (_, i) => {
      const socket = {readyState: 1, bufferedAmount: 0, send() {}, close() { this.readyState = 3; }};
      hub.receive(socket, {type: 'enter', version: mapVersion, code, name: name(i + 1), seekTools: true, commandAcks: true, ownerEpoch: true});
      const player = [...hub.rooms.get(code).players.values()].find(peer => peer.socket === socket);
      player.seekTurns = 1e6; // The person always seeks: the room picks who has sought least.
      return {socket, player, seq: 0};
    });
  }

  const order = (bot, type, data) => hub.receive(bot.socket, {type, seq: ++bot.seq, round: hub.rooms.get(code).game.round, ...data});

  // Different places, not next to each other when the school allows.
  function plan(game) {
    const taken = [];
    for (const bot of bots) {
      const spawn = game.roster.get(bot.player.id)?.spawn;
      if (!spawn) continue;
      const routes = walkFrom(arena, spawn), near = places.filter(({node}) => routes.has(node) && routes.get(node).metres <= longestRun);
      const apart = near.filter(({cover}) => taken.every(other => distance(other.entry, cover.entry) > 4));
      const free = (apart.length ? apart : near).filter(({cover}) => !taken.includes(cover));
      const choice = free[Math.floor(random() * free.length)];
      bot.cover = choice?.cover;
      bot.path = [];
      for (let node = choice?.node; node; node = routes.get(node).from) bot.path.unshift(node.position.toArray());
      bot.at = null;
      bot.hidden = false;
      bot.tries = 0;
      bot.knockAt = now() + 15_000 + 20_000 + random() * 45_000;
      if (bot.cover) taken.push(bot.cover);
    }
  }

  function run(bot, time) {
    if (!bot.cover || bot.hidden) return;
    const {player} = bot;
    if (!player.pose) return;
    let left = runSpeed * Math.min(.2, (time - (bot.at ?? time)) / 1000), [x, y, z] = player.pose, yaw = player.pose[3];
    bot.at = time;
    while (left > 0 && bot.path.length) {
      const [px, py, pz] = bot.path[0], dx = px - x, dz = pz - z, metres = Math.hypot(dx, dz);
      if (metres > .001) yaw = Math.atan2(-dx, -dz);
      const part = metres ? Math.min(1, left / metres) : 1;
      x += dx * part; z += dz * part; y += (py - y) * part;
      left -= metres * part;
      if (part === 1) bot.path.shift();
    }
    hub.receive(bot.socket, {type: 'pose', pose: [x, y, z, yaw]});
    if (bot.path.length || bot.tries > 4) return;
    bot.tries++;
    order(bot, 'cover-enter', {key: bot.cover.id});
    bot.hidden = Boolean(hub.rooms.get(code).game.school?.hiding.has(player.id));
  }

  function step() {
    const room = hub.rooms.get(code), time = now();
    if (room) {
      const {game} = room;
      if (game.phase === 'loading' && game.ready.has(human)) for (const bot of bots) if (!game.ready.has(bot.player.id)) order(bot, 'ready');
      if (game.phase === 'prep' && plannedRound !== game.round) { plannedRound = game.round; plan(game); }
      if (game.phase === 'prep' || game.phase === 'round') for (const bot of bots) {
        if (game.caught.has(bot.player.id)) continue;
        run(bot, time);
        if (game.phase === 'round' && bot.hidden && time >= bot.knockAt) { bot.knockAt = Infinity; order(bot, 'seek-decoy'); }
      }
    }
    hub.tick();
  }

  return {
    hub, step, get bots() { return bots; }, places,
    // The page's end of the line, with the few parts of a WebSocket the room uses.
    open() {
      const line = {readyState: 0, bufferedAmount: 0,
        send(text) { if (this.readyState === 1) hub.receive(seat, JSON.parse(text)); },
        close(reason = 1000) {
          if (this.readyState === 3) return;
          this.readyState = seat.readyState = 3;
          timers.clearInterval(timer);
          hub.drop(seat, true);
          for (const bot of bots) hub.drop(bot.socket, true);
          bots = [];
          this.onclose?.({code: reason});
        }};
      const seat = {readyState: 1, bufferedAmount: 0, close: reason => line.close(reason), send(data) {
        const message = data.startsWith('{"type":"welcome"') ? JSON.parse(data) : null;
        line.onmessage?.({data});
        if (message && !bots.length) { ({code, id: human} = message); join(); }
      }};
      timers.setTimeout(() => {
        if (line.readyState) return;
        line.readyState = 1;
        line.onopen?.();
        timer = timers.setInterval(step, snapshotInterval);
      }, 0);
      return line;
    },
  };
}

// Paths and hiding places are the files the room service itself reads. The walls
// are the ones on the screen, so `collision` is asked for when a round begins.
export async function openSeekPractice({map, collision, name, request = fetch}) {
  const [paths, layout] = await Promise.all(['nav-network', 'interactions'].map(async kind => {
    const url = `maps/${kind}-v1-${map.version}.json`, response = await request(url);
    if (!response.ok) throw Error('HTTP ' + response.status + ' for ' + url);
    return response.json();
  }));
  if (layout.version !== map.version) throw Error('Hiding places of another school');
  let still;
  const hit = (...ray) => (still ??= collision())(...ray);
  return createSeekPractice({mapVersion: map.version, arena: readArenaNavigation(paths, map, hit), hit, layout: layout.interactions, name});
}

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Hiding places a hider can really step up to. Entries are at eye height.
function findPlaces(arena, covers) {
  const places = [];
  for (const cover of covers) {
    const [x, eye, z] = cover.entry, y = eye - 1.62;
    let node = null, best = reach;
    for (const other of arena.nodes) {
      const {position: p} = other, metres = Math.hypot(p.x - x, p.z - z);
      if (metres < best && Math.abs(p.y - y) < .5) { node = other; best = metres; }
    }
    if (node) places.push({cover, node});
  }
  return places;
}

function walkFrom(arena, [x, y, z]) {
  let first = arena.nodes[0], best = Infinity;
  for (const node of arena.nodes) {
    const {position: p} = node, metres = Math.hypot(p.x - x, p.y - y, p.z - z);
    if (metres < best) { first = node; best = metres; }
  }
  const routes = new Map([[first, {from: null, metres: 0}]]);
  for (const [node, {metres}] of routes) for (const next of node.links)
    if (!routes.has(next)) routes.set(next, {from: node, metres: metres + node.position.distanceTo(next.position)});
  return routes;
}
