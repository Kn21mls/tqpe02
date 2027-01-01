import assert from 'node:assert/strict';
import {createRoomCode,roomSeed} from '../room-code.js';
import test from 'node:test';
import {probeOperatorsCapability, readRoomCode, readRoomService, roomSocketURL, supportsOperators} from '../room-service.js';

const modes = ['hunt', 'seek', 'chaos'];
const loopback = 'http://127.0.0.1:4691';
const site = 'https://play.example';
const online = {kind: 'online', protocol: 1, modes, socketURL: 'wss://rooms.example/socket'};
const code = 'AABBCCDDEE';

test('online invites stay at the lobby and route guests to the correct room', () => {
  const config = readRoomService({...online, base: 'https://unused.example'}, site);
  assert.equal(config.base, site);
  assert.equal(config.localPreview, false);
  assert.equal(roomSocketURL(config).href, online.socketURL);
  assert.equal(roomSocketURL(config, code).href, online.socketURL + '?room=' + code);
  const dev = readRoomService({...online, socketURL: 'ws://127.0.0.1:4692/socket'}, loopback);
  assert.equal(dev.localPreview, true);
  assert.equal(dev.base, loopback);
});

test('LAN invites can advertise the Wi-Fi interface while the socket stays on the page host', () => {
  const lan = {protocol: 1, kind: 'lan', base: 'http://192.168.1.10:4691', modes,
    socketURL: 'ws://127.0.0.1:4691/api/lan/socket'};
  const config = readRoomService(lan, loopback);
  assert.equal(config.base, lan.base);
  assert.equal(roomSocketURL(config, code).href, lan.socketURL);
  assert.equal(readRoomService({...lan, socketURL: 'ws://elsewhere.example/socket'}, loopback), null);
});

test('the public lobby only accepts secure configured game sockets', () => {
  for (const socketURL of ['ws://rooms.example/socket', 'ws://127.0.0.1/socket',
    'https://rooms.example/socket', 'wss://name:key@rooms.example/socket', 'wss://rooms.example/socket?room=other']) {
    assert.equal(readRoomService({...online, socketURL}, site), null);
  }
  assert.equal(readRoomService({protocol: 1, kind: 'legacy'}, site), null);
  assert.equal(readRoomService({...online, protocol: 2}, site), null);
});

test('private Operators beta needs an explicit reply from the configured Worker, independent of other modes', async () => {
  const config = readRoomService({...online, modes:[...modes, 'operators'], listingURL:'/rooms'}, site);
  assert.deepEqual(config.modes, modes);
  for (const body of [{rooms:[]}, {operators:true}, {operators:2}, {operators:1}]) {
    assert.equal(await supportsOperators(config, (url, options) => {
      assert.equal(url.href, 'https://rooms.example/rooms?mode=operators&capabilities=1');
      assert.equal(options.credentials, 'omit');
      return Response.json(body);
    }), body.operators === 1);
  }
  assert.equal(await supportsOperators(config, () => { throw Error('offline'); }), false);
  assert.deepEqual(config.modes, modes);
  const lan = readRoomService({protocol:1, kind:'lan', base:loopback, modes:['operators'],
    socketURL:'ws://127.0.0.1:4691/api/lan/socket'}, loopback);
  assert.deepEqual(lan.modes, ['operators']);
});

test('a static local preview does not probe a production-only cross-origin service', async () => {
  const config = readRoomService({...online,listingURL:'/rooms'},loopback);
  let sent = false;
  assert.equal(await supportsOperators(config,()=>{sent=true;}),false);
  assert.equal(sent,false);
});

test('the Operators explanation distinguishes explicit legacy responses from connection failures', async () => {
  const config = readRoomService({...online, listingURL:'/rooms'}, site);
  assert.equal(await probeOperatorsCapability(config, () => Response.json({operators:1})), 'supported');
  assert.equal(await probeOperatorsCapability(config, () => Response.json({rooms:[]})), 'legacy');
  for (const request of [
    () => Response.json({operators:true}),
    () => Response.json({error:'offline'}, {status:503}),
    () => new Response('not JSON'),
    () => Promise.reject(new DOMException('Aborted', 'AbortError')),
  ]) assert.equal(await probeOperatorsCapability(config, request), 'unreachable');
  assert.equal(await probeOperatorsCapability(null, () => assert.fail('must not fetch')), 'unavailable');
});

test('invite paste extracts only a code and never changes the configured server', () => {
  assert.equal(readRoomCode('  aabbccddee  '), code);
  assert.equal(readRoomCode(' qs7kz '), 'QS7KZ');
  assert.equal(readRoomCode('https://play.example/?room=X8P9Y'), 'X8P9Y');
  assert.equal(readRoomCode('ABCDEZ'), '');
  assert.equal(readRoomCode('ABCDE!'), '');
  assert.equal(readRoomCode('https://play.example/?room=aabbccddee#play'), code);
  assert.equal(readRoomCode('http://192.168.1.100:4691/?room=AABBCCDDEE'), code);
  for (const invalid of ['AABBCCDDE', 'AABBCCDDEZ', 'https://play.example/?room=AABBCCDDEE0',
    'javascript:alert(1)', 'https://play.example/', 'not a link', null]) {
    assert.equal(readRoomCode(invalid), '');
  }
});

test('five-character invites round-trip and every character contributes to Hunt variation', () => {
  for (let i=0;i<30;i++) {
    const invite = createRoomCode();
    assert.match(invite,/^[A-HJ-NP-Z2-9]{5}$/);
    assert.equal(readRoomCode(invite.toLowerCase()),invite);
  }
  assert.equal(roomSeed('Z7WQX'), parseInt('Z7WQX',36));
  assert.notEqual(roomSeed('F7WQX'),roomSeed('F7WQZ'));
  assert.equal(roomSeed('AABBCCDDEE'),0xbbccddee);
});
