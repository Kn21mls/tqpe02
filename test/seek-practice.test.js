import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test, {before} from 'node:test';
import {Mesh, Vector3} from 'three';
import {acceleratedRaycast} from 'three-mesh-bvh';
import {readArenaNavigation} from '../arena-navigation.js';
import {createServerRoom} from '../lan-room.js';
import {createSeekPractice, openSeekPractice, practiceHiders} from '../seek-practice.js';
import {createStillCollision} from '../still-collision.js';
import {loadMapCollision} from '../tools/check_map_geometry.js';
import {readArenaMap} from '../tools/export_arena_collision.js';

const maps = new URL('../dist/room-305/maps/', import.meta.url);
let map, hit, arena, layout, collision;
before(async () => {
  const {map: school, bytes} = await readArenaMap(true);
  collision = await loadMapCollision(bytes, {extended: true, room305: true, rc07: true});
  const read = name => JSON.parse(readFileSync(new URL(name + '-v1-' + school.version + '.json', maps)));
  // As in the page: whole instanced things, searched through their trees.
  Mesh.prototype.raycast = acceleratedRaycast;
  hit = createStillCollision(collision.sourceMeshes);
  map = school;
  arena = readArenaNavigation(read('nav-network'), map, hit);
  layout = read('interactions').interactions;
});

function luck(seed) { return () => (seed = seed * 16807 % 2147483647) / 2147483647; }
// The page's side is the real room client; only the clock is ours.
function sit(seed) {
  let time = 1000, tick, start;
  const statuses = [], seen = [];
  const practice = createSeekPractice({mapVersion: map.version, arena, hit, layout, now: () => time, random: luck(seed),
    timers: {setTimeout: task => { start = task; }, setInterval: task => { tick = task; return 1; }, clearInterval() { tick = null; }}});
  const room = createServerRoom({kind: 'practice', base: 'http://localhost/', open: practice.open},
    {onCode() {}, onStatus: status => statuses.push(status), onSnapshot: (snapshot, self) => seen.push({snapshot, self}), onEvent() {}});
  room.start(map.version, undefined, {mode: 'seek', seekTools: true});
  start();
  return {practice, room, statuses, get last() { return seen.at(-1); }, get running() { return Boolean(tick); },
    pass(ms) { for (const until = time + ms; time < until && tick;) { time += 50; tick(); } }};
}
const phase = game => game.last.snapshot.game.phase;

test('one person seeks, five hide by the ordinary rules, and the next round starts in the same room', t => {
  const game = sit(3);
  t.after(() => game.room.close());
  game.pass(600);
  assert.deepEqual(game.statuses, ['room-lan-ready']);
  assert.equal(game.last.snapshot.players.length, practiceHiders + 1);
  assert.equal(game.last.snapshot.owner, game.last.self);
  for (let round = 1; round <= 2; round++) {
    const send = (type, data) => game.room.command(type, {round: game.last.snapshot.game.round, ...data});
    send('start');
    game.pass(100);
    assert.equal(phase(game), 'loading');
    game.pass(4000);
    assert.equal(phase(game), 'loading', 'nobody starts before the school is on the screen');
    send('ready');
    game.pass(200);
    assert.equal(phase(game), 'prep');
    const {hub, bots} = game.practice, room = [...hub.rooms.values()][0];
    assert.equal(room.game.hunter, game.last.self, 'the person always seeks');
    game.pass(15_000);
    assert.equal(phase(game), 'round');
    const hiding = room.game.school.hiding, places = bots.map(bot => hiding.get(bot.player.id));
    assert.ok(places.every(Boolean), 'everybody is hidden in time: ' + places);
    assert.equal(new Set(places).size, practiceHiders);
    if (round === 1) {
      game.pass(91_000);
      assert.equal(phase(game), 'final');
      assert.equal(room.game.winner, 'students');
    } else {
      // The seeker stands in front of every place and looks inside.
      for (const bot of bots) {
        const {cover} = bot, seeker = room.players.get(game.last.self);
        const dx = cover.threshold[0] - cover.entry[0], dz = cover.threshold[2] - cover.entry[2];
        seeker.pose = [cover.entry[0], cover.entry[1] - 1.62, cover.entry[2], Math.atan2(-dx, -dz)];
        send('seek-inspect', {key: cover.id});
        game.pass(1200);
        assert.ok(room.game.caught.has(bot.player.id) || room.game.phase === 'final', cover.id);
      }
      assert.equal(room.game.winner, 'monster');
    }
  }
});

test('whatever the draw, hiders find places and never break a rule', () => {
  const used = new Set();
  for (const seed of [11, 222, 3333, 44_444]) {
    const game = sit(seed);
    game.pass(600);
    game.room.command('start', {round: game.last.snapshot.game.round});
    game.pass(100);
    game.room.command('ready', {round: game.last.snapshot.game.round});
    game.pass(15_300);
    const room = [...game.practice.hub.rooms.values()][0];
    assert.equal(room.game.school.hiding.size, practiceHiders, 'seed ' + seed);
    for (const id of room.game.school.hiding.values()) used.add(id);
    game.room.close();
    assert.equal(game.running, false);
    assert.equal(game.practice.hub.rooms.size, 0, 'the room is gone with its only person');
  }
  assert.ok(used.size > 10, 'different places: ' + used.size);
});

test('the walls in the page answer like the ones of the service, also when things have moved', () => {
  const random = luck(11), from = new Vector3(), way = new Vector3(), rays = [];
  const desks = layout.covers.filter(({prop}) => prop);
  const answer = contact => contact ? contact.distance.toFixed(3) : 'free';
  for (let i = 0; i < 700; i++) {
    const near = arena.nodes[Math.floor(random() * arena.nodes.length)].position;
    from.copy(near).y += .3 + random() * 1.4;
    way.set(random() - .5, (random() - .5) * .8, random() - .5).normalize();
    const desk = i % 3 ? null : desks[Math.floor(random() * desks.length)];
    if (desk) {
      way.fromArray(desk.threshold).sub(from.fromArray(desk.entry));
      way.set(way.x * 1.6 + random() - .5, way.y + random() * .8, way.z * 1.6 + random() - .5).normalize();
    }
    rays.push([from.clone(), way.clone(), desk ? 4 : .4 + random() * 6, desk?.prop ?? null]);
  }
  const service = rays.map(ray => answer(collision.hit(...ray)));
  assert.deepEqual(rays.map(ray => answer(hit(...ray))), service);
  assert.ok(service.filter(distance => distance !== 'free').length > 150);
  assert.ok(rays.some((ray, i) => ray[3] && service[i] !== answer(collision.hit(ray[0], ray[1], ray[2]))), 'a thing does not stop itself');
  const moved = [...new Set(collision.doors.values())].slice(0, 40), was = moved.map(hinge => hinge.rotation.y);
  for (const hinge of moved) { hinge.rotation.y += 1.4; hinge.updateMatrixWorld(true); }
  try { assert.deepEqual(rays.map(ray => answer(hit(...ray))), service); }
  finally { moved.forEach((hinge, i) => { hinge.rotation.y = was[i]; hinge.updateMatrixWorld(true); }); }
});

test('the page opens the room from the files of its own school only', async () => {
  const read = url => ({ok: true, json: async () => JSON.parse(readFileSync(new URL(url.replace('maps/', ''), maps)))});
  let asked = 0;
  const practice = await openSeekPractice({map, collision: () => { asked++; return hit; }, request: async url => read(url)});
  assert.ok(practice.places.length > practiceHiders * 10, 'places: ' + practice.places.length);
  assert.equal(asked, 0, 'the walls are not on the screen yet');
  await assert.rejects(openSeekPractice({map, collision() {}, request: async url => url.includes('interactions') ? {ok: true, json: async () => ({version: 'x'})} : read(url)}), /another school/);
  await assert.rejects(openSeekPractice({map, collision() {}, request: async () => ({ok: false, status: 404})}), /404/);
});

test('both pages offer the bots, in both languages', async () => {
  const {gameCopy} = await import('../game-copy.js');
  for (const page of ['index.html', 'room-305/index.html'])
    assert.match(readFileSync(new URL('../dist/' + page, import.meta.url), 'utf8'), /<button class="ghost" id="practice-room" type="button" hidden>/);
  for (const language of ['ru', 'en']) for (const key of ['seekPractice', 'botName', 'room-practice']) assert.ok(gameCopy[language][key]);
});
