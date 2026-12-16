import assert from 'node:assert/strict';
import test from 'node:test';
import {createRoomHub} from '../room-hub.js';
import {readRoomService} from '../room-service.js';

const version = '1'.repeat(64);
const pairing = {chaosCircuit:true, chaosDelivery:true, commandAcks:true, ownerEpoch:true};
const rules = {create: () => ({round: 0}), joinAllowed: () => true};
function loopback(playtestCircuit, playtestAssignment = false) {
  const modes = Object.fromEntries(['hunt','chaos','seek','operators'].map(mode => [mode,rules]));
  const hub = createRoomHub({mapVersion:version,modes,playtestCircuit,playtestAssignment});
  function connect(options) {
    const frames = [];
    const socket = {readyState:1,bufferedAmount:0,send(data){frames.push(JSON.parse(data));},
      close(){this.readyState=3;}};
    hub.receive(socket,{type:'enter',version,...options});
    return {socket, first:frames[0]};
  }
  return {connect, hub};
}

test('Local Chaos Circuit requires the paired service capabilities on create, join and rejoin', () => {
  const {connect,hub} = loopback(true);
  assert.equal(connect({mode:'chaos'}).first.error,'room-playtest-version');
  for (const key of Object.keys(pairing)) {
    assert.equal(connect({mode:'chaos',...pairing,[key]:false}).first.error,'room-playtest-version');
  }
  assert.equal(hub.rooms.size,0);
  const {socket,first:{code,id,ticket,commandAcks}} = connect({mode:'chaos',...pairing});
  assert.equal(commandAcks,true);
  assert.equal(hub.rooms.get(code).players.get(id).chaosCircuit,true);
  assert.equal(connect({code,mode:'hunt'}).first.error,'room-playtest-version','actual room mode controls admission');
  assert.equal(connect({code,...pairing}).first.type,'welcome');
  hub.drop(socket);
  assert.equal(connect({code,ticket}).first.error,'room-playtest-version');
  assert.equal(connect({code,ticket,...pairing}).first.id,id);
  for (const mode of ['hunt','seek','operators']) assert.equal(connect({mode}).first.type,'welcome');
});

test('Default LAN and Worker construction does not activate Chaos Circuit', () => {
  const {connect,hub} = loopback(false);
  for (const mode of ['chaos','hunt','seek','operators']) {
    const {first:{code,id}} = connect({mode,...pairing});
    assert.equal(hub.rooms.get(code).players.get(id).chaosCircuit,undefined);
    assert.equal(hub.rooms.get(code).players.get(id).operatorsAssignment,undefined);
    assert.equal(connect({code}).first.type,'welcome');
  }
});

test('Capability is retained by same-machine LAN discovery only', () => {
  const local = 'http://127.0.0.1:4691';
  const data = {protocol:1,modes:['chaos'],kind:'lan',base:local,
    chaosCircuit:true,operatorsAssignment:true,socketURL:'ws://127.0.0.1:4691/api/lan/socket'};
  assert.equal(readRoomService(data,local).chaosCircuit,true);
  assert.equal(readRoomService(data,local).operatorsAssignment,true);
  assert.equal(readRoomService({...data,kind:'online'},local).operatorsAssignment,undefined);
  assert.equal(readRoomService({...data,base:'http://192.168.1.11:4691'},local).operatorsAssignment,undefined);
  assert.equal(readRoomService({...data,chaosCircuit:1},local).chaosCircuit,undefined);
  assert.equal(readRoomService({...data,kind:'online'},local).chaosCircuit,undefined);
  assert.equal(readRoomService({...data,base:'http://192.168.1.11:4691'},local).chaosCircuit,undefined);
});

test('Opt-in Operators requires its independent capability, keeping Chaos and Hunt unaffected', () => {
  const {connect,hub} = loopback(false,true);
  const direct = {operatorsAssignment:true,commandAcks:true,ownerEpoch:true};
  for (const key of Object.keys(direct)) {
    assert.equal(connect({mode:'operators',...direct,[key]:false}).first.error,'room-playtest-version');
  }
  const {socket,first:{code,id,ticket}} = connect({mode:'operators',...direct});
  assert.equal(hub.rooms.get(code).players.get(id).operatorsAssignment,true);
  assert.equal(connect({code,mode:'chaos',...pairing}).first.error,'room-playtest-version');
  assert.equal(connect({code,...direct}).first.type,'welcome');
  hub.drop(socket);
  assert.equal(connect({code,ticket}).first.error,'room-playtest-version');
  assert.equal(connect({code,ticket,...direct}).first.id,id);
  assert.equal(connect({mode:'chaos'}).first.type,'welcome');
  assert.equal(connect({mode:'hunt'}).first.type,'welcome');
});
