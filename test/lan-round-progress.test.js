import assert from 'node:assert/strict';
import test from 'node:test';
import {Vector3} from 'three';
import {createArenaRoomRules} from '../room-arena.js';
import {createRoomHub} from '../room-hub.js';
import {createLanRoundProgress} from '../room-round-progress.js';
import {compactSnapshots, createSnapshotReader} from '../room-snapshots.js';

const version = 'a'.repeat(64);
function fixture(enabled) {
  let clock=2000;
  const nodes=Array.from({length:8}, (_, i) => ({position:new Vector3(0,0,i*1.3)}));
  const arena={nodes, hunterStart:nodes[0], taskNodes:[nodes[1],nodes[2],nodes[3]], contains:()=>true};
  const hit=(point,direction,range)=>direction.y===-1 && point.y>=0 && point.y<=range
    ? {point:new Vector3(point.x,0,point.z)} : null;
  function createAuthority() {
    const rules=createArenaRoomRules('chaos',arena,hit,{}, {playtestRoundProgress:enabled});
    return createRoomHub({mapVersion:version,modes:{chaos:rules},now:()=>clock});
  }
  const hub=createAuthority();
  function peer(code, ticket, authority = hub) {
    const reader=createSnapshotReader();
    const frames=[];
    const socket={readyState:1,bufferedAmount:0,send(raw) {
      const msg=JSON.parse(raw);
      frames.push(msg.type==='snapshot' ? reader(msg) : msg);
    },close(){this.readyState=3;}};
    const send=(type,value={})=>authority.receive(socket,{type,...value});
    send('enter',{code,ticket,mode:'chaos',version,format:compactSnapshots,name:'Preview Player'});
    return {socket,send,frames,welcome:frames[0],get latest(){return frames.findLast(frame=>frame?.type==='snapshot');}};
  }
  const host=peer();
  const guest=peer(host.welcome.code);
  const final=()=>{clock+=61_000;hub.tick();};
  const begin=(round)=>{
    host.send('start');
    host.send('ready',{round});
    guest.send('ready',{round});
    hub.tick();
    clock+=3250;
    hub.tick();
    assert.equal(host.latest.game.phase,'round');
  };
  return {host,guest,begin,final,hub,createAuthority,peer,advance(ms){clock+=ms;hub.tick();}};
}

test('only an accepted panel earns a private frozen round preview receipt; no duplicate or cross-round reward', () => {
  const {host,guest,begin,final,advance}=fixture(true);
  begin(1);
  const arbitrary={scope:'lan-preview',previewXp:999,version:1,round:1,receiptId:'fake'};
  guest.send('roundReceipt', {round:1,roundReceipt:arbitrary});
  guest.send('panel',{round:1,index:999,previewXp:999});
  // Server accepts genuine travel and recomputes panel range; the claimed XP field is irrelevant.
  host.send('pose',{pose:[0,0,1.3,0],roundReceipt:arbitrary});
  host.send('panel',{round:1,index:0,roundReceipt:arbitrary});
  host.send('panel',{round:1,index:0,roundReceipt:arbitrary});
  advance(500);
  assert.equal(host.latest.game.blue,1);
  assert.equal(host.latest.game.red,0);
  assert.equal(host.latest.game.roundReceipt,undefined);
  final();
  const {receiptId,...record} = host.latest.game.roundReceipt;
  assert.match(receiptId,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.deepEqual(record,{version:1,scope:'lan-preview',mode:'chaos',round:1,sources:['panel','team-win'],previewXp:10});
  assert.equal(guest.latest.game.roundReceipt,undefined);
  assert.doesNotMatch(JSON.stringify(guest.latest),/previewXp|team-win/);
  const received=host.latest.game.roundReceipt;
  advance(800);
  assert.deepEqual(host.latest.game.roundReceipt,received);
  begin(2);
  assert.equal(host.latest.game.roundReceipt,undefined);
  final();
  assert.equal(host.latest.game.roundReceipt,undefined);
});

test('default authority produces no receipt even with a validated result and a claimed opt-in', () => {
  const {host,guest,begin,final}=fixture(false);
  begin(1);
  host.send('pose',{pose:[0,0,1.3,0]});
  host.send('panel',{round:1,index:0,playtestRoundProgress:true});
  final();
  assert.equal(host.latest.game.blue,1);
  assert.equal(host.latest.game.roundReceipt,undefined);
  assert.equal(guest.latest.game.roundReceipt,undefined);
});

test('an abandoned round never grants preview XP even after an accepted panel', () => {
  const {host,guest,begin,final,hub}=fixture(true);
  begin(1);
  host.send('pose',{pose:[0,0,1.3,0]});
  host.send('panel',{round:1,index:0});
  hub.drop(guest.socket,true);
  final();
  assert.equal(host.latest.game.blue,1);
  assert.equal(host.latest.game.phase,'final');
  assert.equal(host.latest.game.winner,'abandoned');
  assert.equal(host.latest.game.roundReceipt,undefined);
});

test('the same private receipt is stable across retries, distinct by contributor and rematch', () => {
  const ledger=createLanRoundProgress();
  const ready=new Set(['a','b']), roster=new Map([['a',{team:'blue'}],['b',{team:'red'}]]);
  const game={phase:'round',round:1,ready,roster,winner:null,resultReason:null};
  const a={id:'a'}, b={id:'b'}, spectator={id:'observer'};
  ledger.panelAccepted(game,a.id);
  ledger.settle(game); // early calls never poison the eventual result.
  ledger.panelAccepted(game,b.id);
  Object.assign(game,{phase:'final',winner:'draw',resultReason:'time'});
  ledger.settle(game);
  const first=ledger.view(game,a), other=ledger.view(game,b);
  assert.notEqual(first.receiptId,other.receiptId);
  assert.equal(first.previewXp,5);
  assert.equal(other.previewXp,5);
  assert.ok(Object.isFrozen(first));
  assert.equal(ledger.view(game,spectator),undefined);
  game.winner='red';
  ledger.settle(game);
  assert.equal(ledger.view(game,a),first);
  assert.equal(ledger.view(game,b),other);
  Object.assign(game,{phase:'round',round:2,winner:null,resultReason:null});
  ledger.panelAccepted(game,a.id);
  Object.assign(game,{phase:'final',winner:'blue',resultReason:'time'});
  ledger.settle(game);
  assert.notEqual(ledger.view(game,a).receiptId,first.receiptId);
  assert.equal(ledger.view(game,b),undefined);
});

test('preview XP is excluded from authority checkpoints and never regenerated on restore', () => {
  const {host,guest,begin,final,hub,createAuthority,peer}=fixture(true);
  begin(1);
  host.send('pose',{pose:[0,0,1.3,0]});
  host.send('panel',{round:1,index:0});
  final();
  const receipt=host.latest.game.roundReceipt;
  assert.ok(receipt?.receiptId);
  const save=hub.checkpoint(host.welcome.code);
  assert.equal(save.game.phase,'final');
  assert.equal(save.game.resultReason,'time');
  assert.equal(save.game.blue,1);
  assert.equal(save.game.roundReceipt,undefined);
  assert.doesNotMatch(JSON.stringify(save),new RegExp(receipt.receiptId));
  const restarted=createAuthority();
  assert.equal(restarted.restore(save),true);
  const resumed=peer(host.welcome.code,host.welcome.ticket,restarted);
  const other=peer(guest.welcome.code,guest.welcome.ticket,restarted);
  assert.equal(resumed.welcome.id,host.welcome.id);
  assert.equal(other.welcome.id,guest.welcome.id);
  // Neither a previous receipt nor an arbitrary value grants authority after restore.
  resumed.send('roundReceipt',{round:1,roundReceipt:{...receipt,previewXp:999,scope:'public'}});
  restarted.tick();
  assert.equal(resumed.latest.game.winner,'blue');
  assert.equal(resumed.latest.game.roundReceipt,undefined);
  assert.equal(other.latest.game.roundReceipt,undefined);
});
