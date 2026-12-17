import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {godotRoomConfig} from '../tools/godot-room-config.mjs';
import {currentRoomMap as pin} from '../room-map-version.js';
import {readRoomCode, readRoomService, roomSocketURL} from '../room-service.js';

const site = 'https://nisfiles.vercel.app';
const mirror = 'https://tqpe02.vercel.app';
const capabilityURL = 'https://nis-files-rooms.nis-files-game.workers.dev/rooms?capabilities=1';
const active = {VERCEL_ENV: 'production', NIS_GODOT_PUBLIC_ROOMS: '1'};
const authored = JSON.parse(await readFile(new URL('../dist/room-service.json', import.meta.url), 'utf8'));
const success = {operators: 1, mapVersion: pin, mapVersions: [pin]};
const noNetwork = () => assert.fail('an inactive switch must not ask a Worker for capabilities');

function reply(origin, caps = success, status = 200) {
  return Response.json(caps, {status, headers: {'Access-Control-Allow-Origin': origin}});
}

test('ordinary, preview and disabled production builds preserve the legacy service without a probe', async () => {
  assert.equal(authored.godotSocketURL, undefined);
  for (const env of [{}, {VERCEL_ENV: 'production'}, {...active, VERCEL_ENV: 'preview'},
    {...active, VERCEL_ENV: 'development'}, {...active, NIS_GODOT_PUBLIC_ROOMS: '0'}]) {
    assert.deepEqual(await godotRoomConfig(authored, env, noNetwork), authored);
  }
});

test('optional build readiness check probes the existing address without changing it', async () => {
  const touched = [];
  const config = await godotRoomConfig(authored, active, (url, options) => {
    assert.equal(url, capabilityURL);
    assert.equal(options.method, undefined); // GET only. No room is created or joined.
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    touched.push(options.headers.Origin);
    return reply(options.headers.Origin);
  });
  assert.deepEqual(touched.sort(), [site, mirror].sort());
  assert.deepEqual(config, authored);
  assert.equal(authored.godotSocketURL, undefined);
});

test('old invite links still route to the same Worker; no config replacement', async () => {
  for (const origin of [site, mirror]) {
    const expected = readRoomService(authored, origin);
    const invite = new URL('/?room=0A1B2C3D4E', origin);
    const code = readRoomCode(invite.href);
    const config = await godotRoomConfig(authored, active, (_url, {headers}) => reply(headers.Origin));
    assert.deepEqual(readRoomService(config, origin), expected);
    assert.equal(roomSocketURL(expected, code).href, authored.socketURL + '?room=' + code);
  }
});

test('existing-name deploy differs only in the Godot-only profile, with exactly the same DO tags', async () => {
  const production = await readFile(new URL('../internet/wrangler.production.toml', import.meta.url), 'utf8');
  const candidate = await readFile(new URL('../internet/wrangler.godot-existing.toml', import.meta.url), 'utf8');
  assert.match(production, /^name = "nis-files-rooms"$/m);
  assert.equal(candidate.split('\n').filter(line => !line.startsWith('#')).join('\n'),
    production.replace('RC07_ROOMS = "1"', 'GODOT_ROOMS_ONLY = "1"'));
});

const badReplies = {
  'legacy Operators-only response': [() => reply(site, {operators: 1}), /Godot-only current-map/],
  'two-map authority': [() => reply(site, {...success, mapVersions: [pin, 'legacy']}), /Godot-only current-map/],
  'incorrect default map': [() => reply(site, {...success, mapVersion: 'legacy'}), /Godot-only current-map/],
  'operators missing': [() => reply(site, {...success, operators: 0}), /Operators are required/],
  'absent service': [() => reply(site, {}, 404), /HTTP 200/],
  'wrong CORS': [() => reply('*'), /wrong CORS/],
  'unknown content type': [() => new Response('<html>', {headers:{'Access-Control-Allow-Origin':site}}), /not JSON/],
  'invalid data': [() => new Response('{', {headers:{'Access-Control-Allow-Origin':site, 'Content-Type':'application/json'}}), /invalid capability JSON/],
  'request rejection': [() => { throw new Error('unreachable'); }, /request failed/],
};
for (const [label, [bad, message]] of Object.entries(badReplies)) {
  test('opt-in refuses ' + label, async () => {
    await assert.rejects(godotRoomConfig(authored, active, (_url, {headers}) =>
      headers.Origin === site ? bad() : reply(mirror)), message);
    assert.equal(authored.godotSocketURL, undefined);
  });
}

test('no server replacement or alternate override is accepted', async () => {
  await assert.rejects(godotRoomConfig({...authored, socketURL: 'wss://example.invalid/socket'}, active, noNetwork),
    /unchanged existing room service/);
  await assert.rejects(godotRoomConfig({...authored, godotSocketURL: 'wss://example.invalid/socket'}, {}, noNetwork),
    /not an override/);
});
