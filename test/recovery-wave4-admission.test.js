import assert from 'node:assert/strict';
import test from 'node:test';
import {createRoomHub} from '../room-hub.js';
import {readRoomService} from '../room-service.js';

const version = '1'.repeat(64);
const controls = {recoveryWave4: true, chaosDelivery: true, seekTools: true, commandAcks: true, ownerEpoch: true};
const rules = {create: () => ({round: 0}), joinAllowed: () => true};
function server(recoveryWave4) {
  const modes = Object.fromEntries(['hunt', 'chaos', 'seek', 'operators'].map(mode => [mode, rules]));
  const hub = createRoomHub({mapVersion: version, modes, recoveryWave4});
  const connect = options => {
    const frames = [];
    const socket = {readyState: 1, bufferedAmount: 0, send: data => frames.push(JSON.parse(data)), close() { this.readyState = 3; }};
    hub.receive(socket, {type: 'enter', version, ...options});
    return {socket, result: frames[0]};
  };
  return {connect, hub};
}

test('opt-in server requires matching controls before creating or joining experimental rooms', () => {
  const {connect, hub} = server(true);
  for (const mode of ['chaos', 'seek', 'operators']) {
    assert.equal(connect({mode}).result.error, 'room-playtest-version');
    assert.equal(connect({mode, ...controls, commandAcks: false}).result.error, 'room-playtest-version');
    assert.equal(connect({mode, ...controls, ownerEpoch: false}).result.error, 'room-playtest-version');
    if (mode === 'chaos') assert.equal(connect({mode, ...controls, chaosDelivery: false}).result.error, 'room-playtest-version');
    if (mode === 'seek') assert.equal(connect({mode, ...controls, seekTools: false}).result.error, 'room-playtest-version');
  }
  assert.equal(hub.rooms.size, 0);
  for (const mode of ['chaos', 'seek', 'operators']) {
    const {result: {code, ticket, id, commandAcks}, socket} = connect({mode, ...controls});
    assert.equal(hub.rooms.get(code).players.get(id).recoveryWave4, true);
    assert.equal(commandAcks, true);
    assert.equal(connect({code}).result.error, 'room-playtest-version');
    hub.drop(socket);
    assert.equal(connect({code, ticket}).result.error, 'room-playtest-version');
    assert.equal(connect({code, ticket, ...controls}).result.id, id);
  }
  assert.equal(connect({mode: 'hunt'}).result.type, 'welcome');
});

test('a normal service keeps every existing mode compatible', () => {
  const {connect, hub} = server(false);
  for (const mode of ['hunt', 'chaos', 'seek', 'operators']) {
    const {result: {code, id}} = connect({mode});
    assert.equal(hub.rooms.get(code).players.get(id).recoveryWave4, false);
    assert.equal(connect({code, ...controls}).result.type, 'welcome');
  }
});

test('only a same-machine LAN advertises the experimental admission flag to the client', () => {
  const local = 'http://127.0.0.1:4691';
  const data = {protocol: 1, modes: ['chaos'], kind: 'lan', base: local,
    recoveryWave4: 1, socketURL: 'ws://127.0.0.1:4691/api/lan/socket'};
  assert.equal(readRoomService(data, local).recoveryWave4, true);
  assert.equal(readRoomService({...data, recoveryWave4: true}, local).recoveryWave4, undefined);
  assert.equal(readRoomService({...data, kind: 'online'}, local).recoveryWave4, undefined);
  assert.equal(readRoomService({...data, base: 'http://192.168.1.11:4691'}, local).recoveryWave4, undefined);
});
