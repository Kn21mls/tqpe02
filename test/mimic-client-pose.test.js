import assert from 'node:assert/strict';
import test from 'node:test';
import {createServerRoom} from '../lan-room.js';
import {poseCrouched} from '../room-snapshots.js';

test('only an opted-in waiting lobby gets one bounded real crouch sampling burst', () => {
  const properties = Object.fromEntries(['WebSocket','performance','location'].map(key =>
    [key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  let now = 0, socket, room;
  class Wire {
    static OPEN = 1;
    readyState = 1;
    bufferedAmount = 0;
    poses = [];
    constructor() { socket = this; }
    send(bytes) {
      const message = JSON.parse(bytes);
      if (message.type === 'pose') this.poses.push([now,message.body]);
    }
    receive(message) { this.onmessage({data:JSON.stringify(message)}); }
    close() {}
  }
  try {
    Object.defineProperty(globalThis,'WebSocket',{value:Wire,configurable:true});
    Object.defineProperty(globalThis,'performance',{value:{now:()=>now},configurable:true});
    Object.defineProperty(globalThis,'location',{value:{search:''},configurable:true});
    const run = (mode,phase,mimicMotion,kind) => {
      room?.close();
      now = 0;
      const cfg={kind,base:'http://127.0.0.1:4691',socketURL:'ws://127.0.0.1:4691/api/lan/socket'};
      room=createServerRoom(cfg,{onCode(){},onStatus(){},onSnapshot(){}});
      room.start('f'.repeat(64),null,{mode});
      socket.onopen();
      socket.receive({type:'welcome',id:'player',code:'123ABCD456',ticket:'ticket',mode,max:12});
      socket.receive({type:'snapshot',mode,game:{phase,round:0,mimicMotion},players:[]});
      for (now = 0; now <= 900; now += 50) room.send([2,0,3],0,poseCrouched);
      return socket.poses.map(([time])=>time);
    };
    assert.deepEqual(run('chaos','wait',true,'lan'),[0,100,200,300,400,500]);
    assert.deepEqual(run('chaos','wait',false,'lan'),[0]);
    assert.deepEqual(run('chaos','round',true,'lan'),[0]);
    assert.deepEqual(run('chaos','wait',true,'online'),[0]);
    assert.deepEqual(run('seek','wait',true,'lan'),[0]);
  } finally {
    room?.close();
    for (const [key,value] of Object.entries(properties)) {
      if (value) Object.defineProperty(globalThis,key,value);
      else delete globalThis[key];
    }
  }
});
