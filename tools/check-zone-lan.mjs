// Real loopback server, two scripted protocol clients. This verifies movement
// receipts, not browser input, human play, a public room or 305 playback.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {Vector3} from 'three';
import {WebSocket} from 'ws';
import {readRoomService} from '../room-service.js';
import {loadZoneNavigation} from '../arena-navigation.js';
import {createSchoolInteractions} from '../room-school.js';
import {readArenaMap, describeSchool} from './export_arena_collision.js';
import {loadMapCollision} from './check_map_geometry.js';
import {fitLegacyDoors} from './legacy-room-doors.js';

const desk = process.argv.includes('--desk');
const mode = desk ? 'seek' : 'operators';
const rc07 = !process.argv.includes('--legacy');
const host = spawn(process.execPath, ['tools/lan-server.js', '--loopback', '--zones', ...(rc07 ? ['--rc07'] : [])], {
  env: {...process.env, NIS_LAN_PORT:'0'}, stdio:['ignore','pipe','inherit'],
});
const sockets = [];
async function wait(read, message) {
  const end = performance.now() + 2600;
  while (performance.now() < end) {
    if (read()) return;
    await delay(10);
  }
  throw Error(message);
}
try {
  const origin = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('LAN startup timed out')), 90000);
    host.on('exit', code => { clearTimeout(timeout); reject(Error('LAN exited ' + code)); });
    host.stdout.on('data', data => {
      const found = String(data).match(/http:\/\/127\.0\.0\.1:\d+/);
      if (found) { clearTimeout(timeout); resolve(found[0]); }
    });
  });
  const svc = readRoomService(await (await fetch(origin + '/room-service.json', {headers:{Connection:'close'}})).json(), origin);
  assert.ok(svc?.zoneRevision);
  const {map, bytes} = await readArenaMap(rc07);
  let collision;
  const arena = await loadZoneNavigation(map, (...args) => collision.hit(...args), svc.zoneRevision,
    (url, options) => fetch(origin + url, options));
  collision = await loadMapCollision(bytes, {extended:true, room305:rc07, rc07});
  const interactions = fitLegacyDoors(map, describeSchool(collision), collision.doors);
  const school = createSchoolInteractions(interactions, collision.hit);
  async function enter(extra = {}) {
    const ws = new WebSocket(svc.socketURL, {origin});
    sockets.push(ws);
    const peer = {ws, send: value => ws.send(JSON.stringify(value))};
    ws.on('message', raw => {
      const frame = JSON.parse(raw);
      peer[frame.type] = frame;
    });
    await once(ws, 'open');
    peer.send({type:'enter', version:map.version, mode, commandAcks:true,
      zoneRevision:svc.zoneRevision, ...extra});
    await wait(() => peer.error || (peer.welcome && peer.snapshot), 'admission');
    return peer;
  }
  const outdated = await enter({zoneRevision:undefined});
  assert.equal(outdated.error.error, 'room-version');
  outdated.ws.close();
  console.log('profile verified', arena.nodes.length);
  const a = await enter();
  const {id, code} = a.welcome;
  let b = await enter({code});
  const both = condition => [a, b].every(peer => condition(peer.snapshot));
  const visible = (point, subject = id) => both(snapshot => {
    const pose = snapshot.players.find(p => p.id === subject)?.pose;
    return pose && point.distanceTo(new Vector3(...pose)) < .002;
  });
  const sendPose = (peer, pose) => peer.send({type:'pose', pose, pitch:0, body:0});
  for (const peer of [a,b]) sendPose(peer, peer.snapshot.game.lobbySpawn);
  await wait(() => visible(arena.first.position), 'spawn mismatch');
  let seq = 0;
  async function command(message, peer = a) {
    peer.send({...message, seq:++seq, round:peer.snapshot.game.round});
    await wait(() => peer['command-ack']?.seq === seq, 'missing command receipt');
    return peer['command-ack'].accepted;
  }
  if (!desk) {
    assert.ok(await command({type:'start', ownerEpoch:a.snapshot.ownerEpoch}));
    await wait(() => both(s => s.game.phase === 'round'), 'Operators did not start');
  }
  const cover = interactions.covers.find(c => c.id === 'under:desk_laminate#bx2ujg');
  const marker = desk ? {id: 'desk', position: cover.entry}
    : rc07 ? map.operatorsReview.entry : map.spawns.find(p => p.id === 'physics-room');
  const target = new Vector3(...marker.position);
  target.y -= 1.62;
  const path = [arena.first, ...arena.route(arena.first, arena.nearestNode(target))];
  assert.ok(path.at(-1).position.distanceTo(target) < .4);
  const route = [...path, ...path.slice(0,-1).reverse()];
  // In the shared Seek lobby the second actor follows two steps behind.
  // Use the seat's actual spawn and require both peers to observe each pose.
  let following = null;
  if (desk) {
    const start = arena.nearestNode(new Vector3(...b.snapshot.game.lobbySpawn));
    const join = [start, ...arena.route(start, arena.first)];
    following = [start, ...join.slice(1), ...path.slice(1, -2)];
    assert.equal(following.length, path.length);
  }
  let opened = 0, metres = 0, outside = false;
  const up = new Vector3(0,1,0);
  // The path is the host's potential graph. A closed leaf still needs a
  // signed, authorised open from a reachable step safely before the swing.
  const blocked = (i, doors) => i < route.length && [.32,.88].some(h => !school.bodyMotionClear(
    {school:{doors}}, route[i-1].position.clone().addScaledVector(up,h), route[i].position.clone().addScaledVector(up,h)));
  for (let i = 1; i < route.length; i++) {
    const prev = route[i-1].position, next = route[i].position;
    if (i % 50 === 0) console.log('progress', i, route.length - 1);
    const seen = new Map(a.snapshot.game.doorsOpen);
    const gate = [i, i+1, i+2, i+3].find(j => blocked(j, seen));
    if (gate) {
      const near = interactions.doors.filter(d => route[gate].position.distanceTo(new Vector3(...d.center)) < 2.6);
      let ok = false;
      for (const door of near) {
        if (seen.has(door.key)) continue;
        for (const side of [-1,1]) {
          // Forecast only. No server writes except through the public commands.
          const trial = new Map(seen).set(door.key, side);
          if (door.pair) trial.set(door.pair, -side);
          if ([gate-1,gate,gate+1,gate+2].some(k => k >= i && blocked(k,trial))) continue;
          await delay(165);
          if (!await command({type:'door', key:door.key, side})) continue;
          await wait(() => both(s => new Map(s.game.doorsOpen).get(door.key) === side), 'door update');
          await delay(420);
          opened++;
          ok = true;
          break;
        }
        if (ok) break;
      }
    }
    const length = prev.distanceTo(next);
    assert.ok(length <= .91);
    await delay(Math.ceil(length * 175));
    sendPose(a, [...next, 0]);
    if (desk && i < path.length) sendPose(b, [...following[i].position, 0]);
    await wait(() => visible(next) && (!desk || i >= path.length || visible(following[i].position, b.welcome.id)),
      'unconfirmed movement ' + i + '/' + (route.length-1));
    metres += length;
    outside ||= Math.max(Math.abs(route[i].x), Math.abs(route[i].z)) > 44;
    if (i === path.length-1) {
      const {ticket, id:guest} = b.welcome;
      if (desk) {
        const key = cover.id;
        const hidden = who => both(s => s.players.find(p => p.id === who)?.pose === null);
        assert.equal(a.snapshot.game.phase, 'wait');
        assert.ok(await command({type:'cover-enter', key}));
        await wait(() => hidden(id) && a.snapshot.game.myCover === key, 'not hidden');
        assert.equal(await command({type:'cover-enter', key}, b), false, 'double booking');
        const feet = [...next];
        assert.equal(await command({type:'cover-leave', key, feet:[feet[0], feet[1]+4, feet[2]]}), false);
        assert.ok(hidden(id));
        assert.ok(await command({type:'cover-leave', key, feet}));
        await wait(() => visible(next) && !a.snapshot.game.myCover, 'not released');
        await delay(160);
        assert.ok(await command({type:'cover-enter', key}, b));
        await wait(() => hidden(guest) && b.snapshot.game.myCover === key, 'second reservation missing');
      }
      b.ws.close();
      await once(b.ws, 'close');
      const stale = await enter({code, ticket, zoneRevision:'0'.repeat(64)});
      assert.equal(stale.error.error, 'room-version');
      stale.ws.close();
      b = await enter({code,ticket});
      assert.equal(b.welcome.id, guest);
      await wait(() => visible(next), 'reconnect at destination');
      assert.deepEqual(a.snapshot.game.doorsOpen, b.snapshot.game.doorsOpen);
      if (desk) {
        assert.equal(b.snapshot.game.myCover, null);
        await delay(160);
        assert.ok(await command({type:'cover-enter', key:cover.id}));
        await wait(() => a.snapshot.game.myCover === cover.id, 'stale reservation');
        assert.ok(await command({type:'cover-leave', key:cover.id, feet:[...next]}));
        await wait(() => visible(next), 'exit after guest recovery');
      }
    }
  }
  assert.ok(outside && (desk || opened) && visible(arena.first.position));
  console.log({map:map.version, mode, phase:a.snapshot.game.phase, transport:'two loopback WS', destination:marker.id,
    acceptedSteps:route.length-1, metres:+metres.toFixed(2), opened, staleRejected:2, resumed:1, returned:true});
} finally {
  for (const ws of sockets) ws.terminate();
  host.kill('SIGTERM');
}
