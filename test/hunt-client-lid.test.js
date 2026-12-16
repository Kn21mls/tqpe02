import assert from 'node:assert/strict';
import test from 'node:test';
import {createServerRoom} from '../lan-room.js';
import * as decisions from '../hunt-decision.js';

// No server hooks: use the normal client protocol, including negotiation,
// duplicate delivery, round changes and a transient socket disconnect.
function fixture(t, {acks = true, steps = false} = {}) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket');
  let wire;
  class Wire {
    static OPEN = 1;
    readyState = 1;
    bufferedAmount = 0;
    sent = [];
    constructor() { wire = this; }
    send(bytes) { this.sent.push(JSON.parse(bytes)); }
    receive(data) { this.onmessage({data:JSON.stringify(data)}); }
    close() {}
  }
  Object.defineProperty(globalThis,'WebSocket',{value:Wire,configurable:true});
  const room = createServerRoom({
    kind: steps ? 'lan' : 'online', huntSteps:steps, base:'http://127.0.0.1:4373',
    socketURL:'ws://127.0.0.1:4373/api/lan/socket',
  },{onCode(){},onStatus(){},onSnapshot(){}});
  t.after(() => {
    room.close();
    if (previous) Object.defineProperty(globalThis,'WebSocket',previous);
    else delete globalThis.WebSocket;
  });
  room.start('a'.repeat(64),null,{mode:'hunt'});
  const update = round => wire.receive({type:'snapshot',mode:'hunt',game:{phase:'round',round},players:[]});
  wire.onopen();
  const enter = wire.sent[0];
  assert.equal(enter.huntLid, true);
  assert.equal(enter.commandAcks, true);
  assert.equal(!!enter.huntSteps, steps);
  wire.receive({type:'welcome',id:'pupil',mode:'hunt',code:'123ABCD456',commandAcks:acks});
  update(1);
  return {wire,room,update,ack:(seq,accepted,round=1) => wire.receive({type:'command-ack',seq,round,accepted})};
}

test('Hunt rejects only the exact lid attempt; a late or duplicate ACK cannot cancel the next hold', t => {
  const {room,wire,ack} = fixture(t);
  const first = [], second = [];
  const data = {round:1,index:0};
  assert.equal(room.command('lid', data, ok=>first.push(ok)),true);
  assert.equal(room.command('lid', data, ok=>second.push(ok)),true);
  assert.deepEqual(wire.sent.at(-1), {type:'lid',round:1,index:0,seq:2});
  ack(1,false,2);
  ack(1,'false');
  assert.deepEqual(first, []);
  ack(1,false);
  ack(1,true);
  assert.deepEqual(first, [false]);
  assert.deepEqual(second, []);
  ack(2,true);
  ack(2,false);
  assert.deepEqual(second, [true]);
});

test('transient Hunt callbacks retire on new round and do not survive a disconnect', t => {
  const {room,wire,update,ack} = fixture(t, {steps:true});
  const calls = [];
  room.command('lid', {index:0,round:1}, ok=>calls.push(ok));
  update(2);
  ack(1,true,1);
  assert.deepEqual(calls, []);
  room.command('lid-ready', {index:0,round:2}, ok=>calls.push(ok));
  wire.onclose({code:1006});
  ack(2,true,2);
  assert.deepEqual(calls, [false]);
});

test('cached servers with no ACK negotiation retain their original unsequenced messages', t => {
  const {room,wire,ack} = fixture(t, {acks:false});
  assert.equal(room.command('lid', {round:1,index:0}, ()=>assert.fail('unsolicited ACK')),true);
  assert.deepEqual(wire.sent.at(-1), {type:'lid',round:1,index:0});
  ack(1,false);
  wire.bufferedAmount = 9000;
  assert.equal(room.command('lid', {round:1,index:0}),false);
});

test('restore the real panel only from a same-round student snapshot, never elapsed time or ACK alone', () => {
  const attempt = {task:0,round:1,until:2600};
  const active = {phase:'round',role:'student',round:1,done:[],openLids:[]};
  const status = (more, patch={}, now=900) => decisions.huntLidResult({...active,...more}, {...attempt,...patch}, now);
  assert.equal(status({}), 'waiting');
  assert.equal(status({}, {rejected:true}), 'rejected');
  assert.equal(status({}, {}, 2600), 'rejected');
  assert.equal(status({openLids:[1]}), 'waiting');
  assert.equal(status({openLids:[0]}), 'open');
  assert.equal(status({openLids:[0]}, {rejected:true}), 'open', 'partner may already have opened the lid');
  assert.equal(status({openLids:[0],huntSteps:{states:{}}}), 'waiting');
  assert.equal(status({openLids:[0],huntSteps:{states:{0:{revision:0}}}}), 'open');
  for (const patch of [{round:2}, {phase:'final'}, {role:'monitor'}, {done:[0]}, {myFall:{}}, {myCover:'locker'}]) {
    assert.equal(status({openLids:[0],...patch}), 'cancel');
  }
});
