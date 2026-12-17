import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {godotRoomConfig} from '../tools/godot-room-config.mjs';
import {currentRoomMap as pin} from '../room-map-version.js';
import {readRoomCode, readRoomService, roomSocketURL} from '../room-service.js';

const site = 'https://nisfiles.vercel.app';
const mirror = 'https://tqpe02.vercel.app';
const godotSocketURL = 'wss://nis-files-rooms-rc07.nis-files-game.workers.dev/socket';
const capabilityURL = 'https://nis-files-rooms-rc07.nis-files-game.workers.dev/rooms?capabilities=1';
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

test('opt-in only decorates the built config once the separate service passes both CORS/map probes', async () => {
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
  assert.deepEqual(config, {...authored, godotSocketURL});
  assert.equal(authored.godotSocketURL, undefined);
});

test('classic code and link still choose exactly the same Worker after opt-in or rollback', async () => {
  const configured = {...authored, godotSocketURL};
  const rolledBack = await godotRoomConfig(configured, {...active, NIS_GODOT_PUBLIC_ROOMS: '0'}, noNetwork);
  assert.deepEqual(rolledBack, authored);
  for (const origin of [site, mirror]) {
    const expected = readRoomService(authored, origin);
    const invite = new URL('/?room=0A1B2C3D4E', origin);
    const code = readRoomCode(invite.href);
    for (const config of [configured, rolledBack]) {
      const service = readRoomService(config, origin);
      assert.deepEqual(service, expected);
      assert.equal(roomSocketURL(service, code).href, authored.socketURL + '?room=' + code);
    }
  }
});

const badReplies = {
  'legacy Operators-only response': [() => reply(site, {operators: 1}), /isolated current-map/],
  'two-map authority': [() => reply(site, {...success, mapVersions: [pin, 'legacy']}), /isolated current-map/],
  'incorrect default map': [() => reply(site, {...success, mapVersion: 'legacy'}), /isolated current-map/],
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

test('opt-in cannot substitute or rewrite the existing classic socket', async () => {
  await assert.rejects(godotRoomConfig({...authored, socketURL: godotSocketURL}, active, noNetwork),
    /unchanged legacy room service/);
});
