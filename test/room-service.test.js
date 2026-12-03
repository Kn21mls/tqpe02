import assert from 'node:assert/strict';
import test from 'node:test';
import {readRoomService, roomSocketURL} from '../room-service.js';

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
