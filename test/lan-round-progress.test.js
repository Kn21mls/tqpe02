import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {deserialize, serialize} from 'node:v8';
import {applyPrivateRoomSettlement} from '../room-private-progress.js';
import {createTestAccountProgress, profileAchievementCatalog, withOperatorsTestAccountProgress} from '../room-test-profile.js';
import {repairSequence} from '../panel-repair.js';
import {gameModes} from '../game-modes.js';
import {Vector3} from 'three';
import {createArenaRoomRules} from '../room-arena.js';
import {createRoomHub} from '../room-hub.js';
import {createLanRoundProgress} from '../room-round-progress.js';
import {compactSnapshots, createSnapshotReader} from '../room-snapshots.js';

const version = 'a'.repeat(64);
function fixture(enabled, {storage, publicRoom = false, fixedRoomCode, mode='chaos', repair=true, layout={}} = {}) {
  let clock=2000;
  const nodes=Array.from({length:8}, (_, i) => ({position:new Vector3(0,0,i*1.3)}));
  const arena={nodes, hunterStart:nodes[mode==='hunt' ? 7 : 0], taskNodes:[nodes[1],nodes[2],nodes[3]], contains:()=>true};
  const hit=(point,direction,range)=>direction.y===-1 && point.y>=0 && point.y<=range
    ? {point:new Vector3(point.x,0,point.z)} : null;
  function createAuthority(privateRoomProgressStorage = storage) {
    const rules=createArenaRoomRules(mode,arena,hit,layout, {playtestRoundProgress:enabled, privateRoomProgressStorage});
    return createRoomHub({mapVersion:version,modes:{[mode]:rules},now:()=>clock,fixedRoomCode});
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
    send('enter',{code,ticket,mode,version,format:compactSnapshots,public:publicRoom,
      ...(mode==='hunt' && repair ? {huntLid:true,panelRepair:true} : {}),name:'Preview Player'});
    return {socket,send,frames,welcome:frames[0],get latest(){return frames.findLast(frame=>frame?.type==='snapshot');}};
  }
  const host=peer();
  const guest=peer(host.welcome.code);
  const final=()=>{clock+=mode==='hunt' ? 181_000 : mode==='seek' ? 91_000 : 61_000;hub.tick();};
  const begin=(round)=>{
    host.send('start');
    host.send('ready',{round});
    guest.send('ready',{round});
    hub.tick();
    clock+=mode==='hunt' ? 10_250 : mode==='seek' ? 15_250 : 3250;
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

// File-backed fixture intentionally has one authority writer, not a multi-process
// lock or deployable adapter. New instances share no memory.
function fixtureStorage(t) {
  const dir = mkdtempSync(join(tmpdir(), 'nis-private-progress-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  return () => {
    const filename = key => join(dir, `${key}.bin`);
    const read = key => {
      try { return deserialize(readFileSync(filename(key))); }
      catch (error) {
        if (error.code === 'ENOENT') return;
        throw error;
      }
    };
    return {read, sealRound(next) {
      const previous = read(next.incarnation);
      const sealed = applyPrivateRoomSettlement(previous, next);
      if (previous === sealed) return;
      const target = filename(next.incarnation);
      writeFileSync(`${target}.tmp`,serialize(sealed),{mode:0o600,flush:true});
      renameSync(`${target}.tmp`,target);
    }};
  };
}
const settlePanel = (host, round = 1) => {
  host.send('pose',{pose:[0,0,1.3,0]});
  host.send('panel',{round,index:0});
};

test('private slot progress commits one server-approved fact and survives fresh authority and private storage instances', t => {
  const newStorage = fixtureStorage(t), storage = newStorage();
  const {host,guest,begin,final,hub,createAuthority,peer}=fixture(false,{storage});
  const {code,ticket} = host.welcome;
  begin(1);
  settlePanel(host);
  const active=hub.checkpoint(code);
  assert.ok(active.game.privateProgress.contributors.has(host.welcome.id));
  assert.equal(storage.read(active.game.privateProgress.incarnation),undefined);
  final();
  const {privateRoomProgress: profile} = host.latest.game;
  assert.deepEqual({...profile,receipt:{...profile.receipt,id:'verified-separately'}},{
    version:1,scope:'private-room-slot',xp:10,level:1,title:'chaos-winner',
    achievements:['chaos-panelist','chaos-round-winner'],unlockedTitles:['chaos-panelist','chaos-winner'],
    stats:{eligibleRounds:1,wins:1,relayRounds:0,relayClears:0},
    receipt:{id:'verified-separately',round:1,kind:'chaos-panel-finish'},
  });
  const {incarnation} = active.game.privateProgress;
  const sealed=storage.read(incarnation);
  assert.deepEqual(sealed.final.facts,[{
    key:[incarnation,1,host.welcome.id,'chaos-panel-finish',1],id:profile.receipt.id,won:true,
  }]);
  assert.equal(guest.latest.game.privateRoomProgress,undefined);
  for (const view of [host.latest,guest.latest])
    assert.doesNotMatch(JSON.stringify(view),new RegExp(incarnation));
  const restarted=createAuthority(newStorage());
  assert.equal(restarted.restore(hub.checkpoint(code)),true);
  const resumed=peer(code,ticket,restarted);
  const other=peer(code,guest.welcome.ticket,restarted);
  other.send('roundReceipt',{round:1,roundReceipt:{...profile.receipt,previewXp:999}});
  restarted.tick();
  assert.deepEqual(resumed.latest.game.privateRoomProgress,profile);
  assert.equal(other.latest.game.privateRoomProgress,undefined);
  assert.deepEqual(storage.read(incarnation),sealed);
});

test('replaying a pre-result checkpoint cannot change a sealed receipt, even with altered valid participation', t => {
  const newStorage=fixtureStorage(t);
  const {host,guest,begin,final,hub,advance,createAuthority,peer}=fixture(false,{storage:newStorage()});
  begin(1);
  const {code,ticket}=host.welcome;
  const before=hub.checkpoint(code);
  settlePanel(host);
  final();
  const first=host.latest.game.privateRoomProgress;
  assert.equal(first.xp,10);
  const replay=createAuthority(newStorage());
  // Rewind the fixture's trusted clock to restore a real active check-point.
  advance(-61_000);
  assert.equal(replay.restore(before),true);
  const resumed=peer(code,ticket,replay);
  const other=peer(code,guest.welcome.ticket,replay);
  settlePanel(other);
  advance(5200);
  settlePanel(resumed);
  advance(5200);
  settlePanel(resumed);
  advance(61_000);
  replay.tick();
  assert.equal(resumed.latest.game.winner,'blue');
  assert.deepEqual(resumed.latest.game.privateRoomProgress,first);
  assert.equal(other.latest.game.privateRoomProgress,undefined);
});

test('legacy checkpoints, public rooms and failed private writes do not earn durable profile data', t => {
  const newStorage=fixtureStorage(t);
  const legacy=fixture(false);
  legacy.begin(1);
  settlePanel(legacy.host);
  legacy.final();
  const old=legacy.hub.checkpoint(legacy.host.welcome.code);
  assert.equal(old.game.privateProgress,undefined);
  const reader=legacy.createAuthority(newStorage());
  assert.ok(reader.restore(old));
  const player=legacy.peer(old.code,legacy.host.welcome.ticket,reader);
  reader.tick();
  assert.equal(player.latest.game.privateRoomProgress,undefined);
  let writes=0;
  const failing={read:()=>undefined,sealRound(){writes++; throw new Error('drive unavailable');}};
  const publicRoom=fixture(false,{storage:failing,publicRoom:true});
  publicRoom.begin(1);
  settlePanel(publicRoom.host);
  publicRoom.final();
  assert.equal(writes,0);
  assert.equal(publicRoom.host.latest.game.privateRoomProgress,undefined);
  const broken=fixture(false,{storage:failing});
  broken.begin(1);
  settlePanel(broken.host);
  broken.final();
  assert.equal(writes,1);
  assert.equal(broken.host.latest.game.winner,'blue');
  assert.equal(broken.host.latest.game.privateRoomProgress,undefined);
});

test('reused invite code is a different incarnation; old ticket and echoed reward cannot be used there', t => {
  const newStorage=fixtureStorage(t), fixedRoomCode='ABCDEF0001';
  const old=fixture(false,{storage:newStorage(),fixedRoomCode});
  old.begin(1);
  settlePanel(old.host);
  old.final();
  const saved=old.hub.checkpoint(fixedRoomCode);
  const prior=old.host.latest.game.privateRoomProgress;
  assert.equal(prior.xp,10);
  const current=fixture(false,{storage:newStorage(),fixedRoomCode});
  const stranger=current.peer(fixedRoomCode,old.host.welcome.ticket);
  assert.equal(stranger.welcome.error,'room-unavailable');
  assert.notEqual(current.hub.checkpoint(fixedRoomCode).game.privateProgress.incarnation,saved.game.privateProgress.incarnation);
  current.begin(1);
  current.host.send('roundReceipt',{round:1,roundReceipt:prior.receipt,claimedXp:prior.xp,incarnation:saved.game.privateProgress.incarnation});
  current.final();
  assert.equal(current.host.latest.game.privateRoomProgress,undefined);
  assert.equal(current.guest.latest.game.privateRoomProgress,undefined);
});

test('private catalogue derives level and titles from three actual timed team wins, not echoed levels', t => {
  const newStorage=fixtureStorage(t), storage=newStorage();
  const {host,begin,final,hub}=fixture(false,{storage});
  const receipts=new Set();
  for (let round=1;round<=3;round++) {
    begin(round);
    host.send('roundReceipt',{round,profile:{xp:999,level:10,title:'fake'}});
    settlePanel(host,round);
    final();
    const profile=host.latest.game.privateRoomProgress;
    assert.equal(profile.xp,round*10);
    assert.equal(profile.level,round===3 ? 2 : 1);
    assert.equal(profile.title,round===3 ? 'chaos-veteran' : 'chaos-winner');
    assert.equal(profile.receipt.round,round);
    receipts.add(profile.receipt.id);
  }
  assert.equal(receipts.size,3);
  const {incarnation}=hub.checkpoint(host.welcome.code).game.privateProgress;
  assert.deepEqual(storage.read(incarnation).profiles,[{slot:host.welcome.id,xp:30,panels:3,wins:3,relayRounds:1,relayClears:1}]);
});

test('only actual Relay panels unlock the slot title; forged and repeated commands do not count across restart', t => {
  const newStorage=fixtureStorage(t), storage=newStorage();
  const {host,guest,begin,final,advance,hub,createAuthority,peer}=fixture(false,{storage});
  const {code,ticket}=host.welcome;

  function clear(round,index) {
    // Each move stays within the authority's distance/ground envelope.
    for (let next=1;next<=index+1;next++) {
      advance(350);
      host.send('pose',{pose:[0,0,1.3*next,0]});
    }
    host.send('panel',{round,index});
  }
  begin(1);
  settlePanel(host);
  final();
  begin(2);
  host.send('panel',{round:2,index:1,relayClears:999}); // wrong target, too far
  advance(350);
  clear(2,0);
  advance(350);
  host.send('panel',{round:2,index:0,relayClears:999}); // already advanced to panel 1
  advance(350);
  clear(2,1);
  final();
  assert.equal(host.latest.game.blue,2);
  assert.deepEqual(host.latest.game.privateRoomProgress.stats,{eligibleRounds:2,wins:2,relayRounds:1,relayClears:2});
  assert.ok(!host.latest.game.privateRoomProgress.unlockedTitles.includes('chaos-relay-anchor'));

  begin(3);
  final(); // idle rematch does not grant XP, contribution or title
  begin(4);
  host.send('roundReceipt',{round:4,profile:{stats:{relayRounds:99,relayClears:99}}});
  clear(4,1);
  final();
  const profile=host.latest.game.privateRoomProgress;
  assert.equal(host.latest.game.blue,1);
  assert.equal(profile.xp,30);
  assert.deepEqual(profile.stats,{eligibleRounds:3,wins:3,relayRounds:2,relayClears:3});
  assert.ok(profile.unlockedTitles.includes('chaos-relay-anchor'));
  assert.ok(profile.achievements.includes('chaos-relay-anchor'));
  assert.equal(profile.title,'chaos-veteran'); // no disruption of the legacy primary title
  assert.equal(guest.latest.game.privateRoomProgress,undefined);

  const checkpoint=hub.checkpoint(code), restarted=createAuthority(newStorage());
  assert.ok(restarted.restore(checkpoint));
  const original=peer(code,ticket,restarted);
  const other=peer(code,guest.welcome.ticket,restarted);
  other.send('roundReceipt',{round:4,receipt:profile.receipt});
  restarted.tick();
  assert.deepEqual(original.latest.game.privateRoomProgress,profile);
  assert.equal(other.latest.game.privateRoomProgress,undefined);
  advance(510);
  restarted.tick();
  assert.deepEqual(original.latest.game.privateRoomProgress,profile);
});

test('old sealed profiles keep XP and titles without backfilling unaudited historic Relay stats', t => {
  const newStorage=fixtureStorage(t), actual=newStorage();
  const legacy={
    read:actual.read,
    sealRound(next) {
      // Shape emitted by the original trusted writer, not a player-supplied document.
      actual.sealRound({...next,facts:next.facts.map(({relayClears,...fact})=>fact)});
    },
  };
  const {host,begin,final,hub,createAuthority,peer}=fixture(false,{storage:legacy});
  begin(1);
  settlePanel(host);
  final();
  begin(2);
  settlePanel(host,2);
  final();
  const {code,ticket}=host.welcome, saved=hub.checkpoint(code);
  delete saved.game.privateProgress.relay;
  const restored=createAuthority(newStorage());
  assert.ok(restored.restore(saved));
  const resumed=peer(code,ticket,restored);
  restored.tick();
  const {xp,stats,receipt}=resumed.latest.game.privateRoomProgress;
  assert.equal(xp,20);
  assert.deepEqual(stats,{eligibleRounds:2,wins:2,relayRounds:0,relayClears:0});
  assert.equal(receipt.id,host.latest.game.privateRoomProgress.receipt.id);
});

function testAccountLab(t) {
  const dir=mkdtempSync(join(tmpdir(),'nis-test-accounts-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const target=join(dir,'profiles.bin');
  const read=()=>{
    if (failRead) throw new Error('storage unavailable');
    try { return deserialize(readFileSync(target)); }
    catch (error) {
      if (error.code === 'ENOENT') return {rooms:new Map(),bindings:new Map(),accounts:new Map()};
      throw error;
    }
  };
  let failNext=false, failRead=false, time=10_000;
  // Fresh adapters use disk, while fresh test session issuers have no account data.
  const authority=()=>{
    const active=new WeakMap();
    function issue(subject,{ttl=60_000, id=crypto.randomUUID()}={}) {
      const handle=Object.freeze({});
      active.set(handle,{subject,id,expiresAt:time + ttl});
      return handle;
    }
    const progress=createTestAccountProgress({
      verifySession: handle=>active.get(handle), now:()=>time,
      db:{read,transaction(update){
        const draft=read(), changed=update(draft);
        if (!changed) return changed;
        writeFileSync(`${target}.tmp`,serialize(draft),{mode:0o600,flush:true});
        if (failNext) { failNext=false; throw new Error('before atomic replace'); }
        renameSync(`${target}.tmp`,target);
        return changed;
      }},
    });
    return {issue,progress};
  };
  return {authority,read,interrupt(){failNext=true;},advanceTime(ms){time+=ms;},
    diskUnavailable(value=true){failRead=value;}, seedLegacy(data){writeFileSync(target,serialize(data),{mode:0o600});}};
}

test('test-account binding is server-only, lobby-only, immutable, distinct per slot, and not shared in snapshots', t => {
  const lab=testAccountLab(t), {progress,issue}=lab.authority();
  const hostAccount=issue('test:host'), partnerAccount=issue('test:partner');
  const {host,guest,hub,begin,final}=fixture(false,{storage:progress});
  const room=hub.checkpoint(host.welcome.code);
  host.send('bindTestProfile',{subject:'test:host',session:{testSubject:'test:host'}});
  assert.equal(lab.read().bindings.size,0);
  assert.equal(hub.bindTestProfile(host.socket,{subject:'test:host'}),false);
  assert.equal(hub.bindTestProfile(host.socket,issue('live:host')),false);
  assert.equal(hub.bindTestProfile(host.socket,hostAccount),true);
  assert.equal(hub.bindTestProfile(host.socket,partnerAccount),false);
  assert.equal(hub.bindTestProfile(guest.socket,hostAccount),false);
  begin(1);
  assert.equal(hub.bindTestProfile(guest.socket,partnerAccount),false);
  settlePanel(host);
  guest.send('roundReceipt',{profile:{xp:100000,victories:99},slot:host.welcome.id});
  final();
  assert.equal(progress.readTestProfile(hostAccount).xp,10);
  assert.equal(progress.readTestProfile(partnerAccount).xp,0);
  assert.equal(progress.readTestProfile({subject:'test:host'}),undefined);
  for (const view of [hub.checkpoint(room.code),host.latest,guest.latest])
    assert.doesNotMatch(JSON.stringify(view),/test:(?:host|partner)|test-account|bindTestProfile/);
  assert.equal(guest.latest.game.privateRoomProgress,undefined);
  assert.ok(progress.revokeTestSession(hostAccount));
  assert.equal(progress.readTestProfile(hostAccount),undefined);

  const publicFixture=fixture(false,{storage:progress,publicRoom:true});
  assert.equal(publicFixture.hub.bindTestProfile(publicFixture.host.socket,partnerAccount),false);
  const ordinary=fixture(false);
  assert.equal(ordinary.hub.bindTestProfile(ordinary.host.socket,partnerAccount),false);
});

test('active account Relay aggregates survive restart; stale checkpoint/outcome replay grants exactly once', t => {
  const lab=testAccountLab(t), before=lab.authority();
  const {host,guest,hub,begin,final,advance,createAuthority,peer}=fixture(false,{storage:before.progress});
  const {code,ticket}=host.welcome;
  assert.ok(hub.bindTestProfile(host.socket,before.issue('test:host')));
  const originalHandle=before.issue('test:host');
  begin(1);
  const staleActive=hub.checkpoint(code);
  settlePanel(host);
  final();
  begin(2);
  settlePanel(host,2);
  advance(350);
  host.send('pose',{pose:[0,0,2.6,0]});
  host.send('panel',{round:2,index:1});
  final();
  begin(3);
  final(); // deliberate idle round has no account grant
  begin(4);
  advance(350);
  host.send('pose',{pose:[0,0,1.3,0]});
  advance(350);
  host.send('pose',{pose:[0,0,2.6,0]});
  host.send('panel',{round:4,index:1});
  final();
  const profile=before.progress.readTestProfile(originalHandle);
  assert.deepEqual(profile,{
    version:1,catalogVersion:2,scope:'test-account',xp:30,level:2,
    levelProgress:{levelStartXp:30,nextLevelAtXp:60,xpToNextLevel:30},
    achievements:['chaos-panelist','chaos-round-winner','chaos-relay-anchor'],
    unlockedTitles:['chaos-panelist','chaos-winner','chaos-veteran','chaos-relay-anchor'],
    entitlementIds:['emote.chaos-signal','cosmetic.chaos-relay-mark'],
    stats:{chaos:{eligibleRounds:3,wins:3,relayRounds:2,relayClears:3,recordedOutcomes:{wins:3,losses:0,draws:0}}},
    records:{chaos:{bestRelayClears:2}},
  });
  assert.deepEqual(new Set(profileAchievementCatalog.map(x=>x.mode)),new Set(Object.keys(gameModes)));
  assert.deepEqual(new Set(profileAchievementCatalog.filter(x=>x.status==='test-active').map(x=>x.mode)),new Set(['chaos','hunt','seek','operators']));

  const after=lab.authority(), newHandle=after.issue('test:host');
  assert.equal(after.progress.readTestProfile(originalHandle),undefined);
  const restarted=createAuthority(after.progress);
  assert.ok(restarted.restore(hub.checkpoint(code)));
  const original=peer(code,ticket,restarted);
  restarted.tick();
  assert.equal(original.latest.game.privateRoomProgress.xp,30);
  assert.deepEqual(after.progress.readTestProfile(newHandle),profile);
  assert.equal(after.progress.readTestProfile(after.issue('test:someone-else')).xp,0);

  const rewind=createAuthority(after.progress);
  advance(staleActive.savedAt-hub.checkpoint(code).savedAt);
  assert.ok(rewind.restore(staleActive));
  const replay=peer(code,ticket,rewind);
  peer(code,guest.welcome.ticket,rewind);
  settlePanel(replay);
  advance(61_000);
  rewind.tick();
  assert.equal(replay.latest.game.blue,1); // actual valid replay, not just a rejected payload
  assert.equal(replay.latest.game.privateRoomProgress,undefined);
  assert.deepEqual(after.progress.readTestProfile(newHandle),profile);
});

test('failed atomic publication leaves neither a sealed room result nor XP; a later valid replay commits once', t => {
  const lab=testAccountLab(t), {progress,issue}=lab.authority();
  const {host,guest,hub,begin,final,advance,createAuthority,peer}=fixture(false,{storage:progress});
  const {code,ticket}=host.welcome;
  const account=issue('test:a');
  assert.ok(hub.bindTestProfile(host.socket,account));
  begin(1);
  settlePanel(host);
  const checkpoint=hub.checkpoint(code);
  lab.interrupt();
  final();
  assert.equal(host.latest.game.winner,'blue');
  assert.equal(host.latest.game.privateRoomProgress,undefined);
  assert.equal(lab.read().rooms.size,0);
  assert.equal(progress.readTestProfile(account).xp,0);
  const after=lab.authority(), restarted=createAuthority(after.progress);
  advance(checkpoint.savedAt-hub.checkpoint(code).savedAt);
  assert.ok(restarted.restore(checkpoint));
  const resumed=peer(code,ticket,restarted);
  peer(code,guest.welcome.ticket,restarted);
  advance(61_000);
  restarted.tick();
  assert.equal(resumed.latest.game.privateRoomProgress.xp,10);
  assert.equal(lab.read().rooms.size,1);
  assert.equal(after.progress.readTestProfile(after.issue('test:a')).xp,10);
  advance(510);
  restarted.tick();
  assert.equal(after.progress.readTestProfile(after.issue('test:a')).xp,10);
});

test('verified test account earns across different room incarnations, while the in-room view is still slot-local', t => {
  const lab=testAccountLab(t);
  let lastCode;
  for (let count=1;count<=2;count++) {
    const {progress,issue}=lab.authority();
    const account=issue('test:returning'), other=issue('test:someone-else');
    const {host,guest,hub,begin,final}=fixture(false,{storage:progress});
    const code=host.welcome.code;
    assert.notEqual(code,lastCode);
    lastCode=code;
    assert.ok(hub.bindTestProfile(host.socket,account));
    assert.ok(hub.bindTestProfile(guest.socket,other));
    begin(1);
    settlePanel(host);
    final();
    assert.equal(host.latest.game.privateRoomProgress.xp,10);
    assert.equal(progress.readTestProfile(account).xp,count*10);
    assert.equal(progress.readTestProfile(other).xp,0);
  }
  assert.equal(lab.read().rooms.size,2);
});

test('private test-account binding expires precisely at the deadline, including after trusted room restore', t => {
  const lab=testAccountLab(t), first=lab.authority();
  const lease=first.issue('test:short',{ttl:100});
  const {host,guest,hub,begin,advance,createAuthority,peer}=fixture(false,{storage:first.progress});
  const {code,ticket}=host.welcome;
  assert.ok(hub.bindTestProfile(host.socket,lease));
  begin(1);
  settlePanel(host);
  const active=hub.checkpoint(code);
  lab.advanceTime(99);
  assert.equal(first.progress.readTestProfile(lease)?.xp,0);
  lab.advanceTime(1);
  assert.equal(first.progress.readTestProfile(lease),undefined);
  const after=lab.authority(), resumed=createAuthority(after.progress);
  assert.ok(resumed.restore(active));
  const restored=peer(code,ticket,resumed);
  peer(code,guest.welcome.ticket,resumed);
  advance(61_000);
  resumed.tick();
  assert.equal(restored.latest.game.privateRoomProgress.xp,10); // room slot is separate
  assert.equal(after.progress.readTestProfile(after.issue('test:short')).xp,0);
});

test('persistent self-revocation stops an already bound session from crediting a restored final', t => {
  const lab=testAccountLab(t), before=lab.authority();
  const lease=before.issue('test:owner');
  const {host,guest,hub,begin,advance,createAuthority,peer}=fixture(false,{storage:before.progress});
  const {code,ticket}=host.welcome;
  assert.ok(hub.bindTestProfile(host.socket,lease));
  begin(1);
  settlePanel(host);
  const active=hub.checkpoint(code), {incarnation}=active.game.privateProgress;
  const grant=lab.read().bindings.get(incarnation).get(host.welcome.id);
  assert.ok(before.progress.revokeTestSession(lease));
  assert.equal(before.progress.readTestProfile(lease),undefined);
  for (const view of [active,host.latest,guest.latest]) assert.doesNotMatch(JSON.stringify(view),new RegExp(grant.id));

  const after=lab.authority(), restored=createAuthority(after.progress);
  const rejectedAuth=after.issue('test:owner',{id:grant.id}); // stale authorization registry still recognizes old grant
  assert.equal(after.progress.readTestProfile(rejectedAuth),undefined);
  assert.ok(restored.restore(active));
  const replay=peer(code,ticket,restored);
  peer(code,guest.welcome.ticket,restored);
  advance(61_000);
  restored.tick();
  assert.equal(replay.latest.game.privateRoomProgress.xp,10);
  assert.equal(after.progress.readTestProfile(after.issue('test:owner')).xp,0);
});

test('same account can refresh before play; unleased historic binding and unavailable storage never read as authorized', t => {
  const lab=testAccountLab(t), {progress,issue}=lab.authority();
  const {host,hub,begin,final}=fixture(false,{storage:progress});
  const old=issue('test:owner',{ttl:2}), refreshed=issue('test:owner');
  assert.ok(hub.bindTestProfile(host.socket,old));
  lab.advanceTime(2);
  assert.equal(progress.readTestProfile(old),undefined);
  assert.ok(!hub.bindTestProfile(host.socket,issue('test:other')));
  assert.ok(hub.bindTestProfile(host.socket,refreshed));
  lab.diskUnavailable();
  assert.equal(progress.readTestProfile(refreshed),undefined);
  assert.equal(progress.revokeTestSession(refreshed),false);
  lab.diskUnavailable(false);
  begin(1);
  settlePanel(host);
  final();
  assert.equal(progress.readTestProfile(refreshed).xp,10);
  const broken=lab.read();
  broken.accounts.get('test:owner').wins = NaN;
  lab.seedLegacy(broken);
  assert.equal(progress.readTestProfile(refreshed),undefined);

  const historic=fixture(false,{storage:progress}), slot=historic.host.welcome.id;
  const {incarnation}=historic.hub.checkpoint(historic.host.welcome.code).game.privateProgress;
  const oldFile=lab.read();
  oldFile.bindings.set(incarnation,new Map([[slot,'test:legacy']]));
  lab.seedLegacy(oldFile);
  historic.begin(1);
  settlePanel(historic.host);
  historic.final();
  assert.equal(historic.host.latest.game.privateRoomProgress.xp,10);
  assert.equal(progress.readTestProfile(issue('test:legacy')).xp,0);
});

test('authority verification errors fail closed and never fall back to a blank profile', () => {
  const service=createTestAccountProgress({verifySession(){throw new Error('issuer unavailable');},
    db:{read(){throw new Error('unexpected protected read');}}});
  assert.equal(service.readTestProfile({}),undefined);
  assert.equal(service.revokeTestSession({}),false);
});

test('account outcome statistics distinguish contributed wins, losses and draws without awarding idle or old history', t => {
  const lab=testAccountLab(t), before=lab.authority();
  const hostLease=before.issue('test:a'), guestLease=before.issue('test:b');
  const {host,guest,hub,begin,final,advance}=fixture(false,{storage:before.progress});
  assert.ok(hub.bindTestProfile(host.socket,hostLease));
  assert.ok(hub.bindTestProfile(guest.socket,guestLease));

  function travel(peer,to) {
    const initial=peer===host ? 0 : 1;
    for (let i=initial+1;i<=to;i++) {
      advance(350);
      peer.send('pose',{pose:[0,0,i*1.3,0]});
    }
  }
  begin(1);
  settlePanel(host);
  travel(guest,2);
  guest.send('panel',{round:1,index:1});
  final();
  assert.equal(host.latest.game.winner,'draw');
  const stat=progress=>progress.stats.chaos.recordedOutcomes;
  assert.deepEqual(stat(before.progress.readTestProfile(hostLease)),{wins:0,losses:0,draws:1});
  assert.deepEqual(stat(before.progress.readTestProfile(guestLease)),{wins:0,losses:0,draws:1});
  assert.deepEqual(before.progress.readTestProfile(guestLease).entitlementIds,[]);

  // Clear only one side's new optional counters to represent a historical store.
  const old=lab.read();
  delete old.accounts.get('test:b').outcomes;
  lab.seedLegacy(old);

  begin(2);
  settlePanel(host,2);
  guest.send('panel',{round:2,index:0}); // guest is spawned at this checkpoint
  advance(350);
  host.send('pose',{pose:[0,0,2.6,0]});
  host.send('panel',{round:2,index:1});
  final();
  assert.equal(host.latest.game.winner,'blue');

  const after=lab.authority();
  const winner=after.progress.readTestProfile(after.issue('test:a'));
  const loser=after.progress.readTestProfile(after.issue('test:b'));
  assert.equal(winner.xp,15);
  assert.equal(loser.xp,10);
  assert.deepEqual(stat(winner),{wins:1,losses:0,draws:1});
  assert.deepEqual(stat(loser),{wins:0,losses:1,draws:0});
  assert.equal(loser.stats.chaos.eligibleRounds,2);
  assert.deepEqual(winner.entitlementIds,['emote.chaos-signal']);
  assert.deepEqual(loser.entitlementIds,[]);
  assert.deepEqual(after.progress.readTestProfile(after.issue('test:idle')).entitlementIds,[]);
});

function finishHuntRepairs(student, advance, {round=1, repair=true}={}) {
  for (let index=0;index<3;index++) {
    advance(360);
    student.send('pose',{pose:[0,0,(index+1)*1.3,0]});
    if (repair) {
      student.send('lid',{round,index});
      advance(2100);
    }
    student.send('panel',{round,index,switches:repairSequence(round+index)});
  }
  advance(50); // normal server evaluation publishes the quota victory
}

test('accepted Hunt lids and switches earn an own-account quota award that survives restart once', t => {
  const lab=testAccountLab(t), before=lab.authority();
  const {host,guest,hub,begin,advance,createAuthority,peer}=fixture(false,{storage:before.progress,mode:'hunt'});
  const hunterLease=before.issue('test:monitor'), studentLease=before.issue('test:technician');
  const {code}=host.welcome;
  assert.ok(hub.bindTestProfile(host.socket,hunterLease));
  assert.ok(hub.bindTestProfile(guest.socket,studentLease));
  begin(1);
  const active=hub.checkpoint(code);
  assert.equal(active.game.hunter,host.welcome.id);
  guest.send('panel',{round:1,index:0,switches:repairSequence(1)});
  guest.send('roundReceipt',{huntRepairs:8,xp:9000});
  advance(400);
  assert.deepEqual(guest.latest.game.done,[]);
  guest.send('lid',{round:1,index:0});
  advance(2100);
  guest.send('panel',{round:1,index:0,switches:[9,9,9]});
  advance(400);
  assert.deepEqual(guest.latest.game.done,[]);
  finishHuntRepairs(guest,advance);
  assert.deepEqual(guest.latest.game.done,[0,1,2]);
  assert.equal(guest.latest.game.winner,'students');
  assert.equal(guest.latest.game.resultReason,'quota');
  assert.equal(guest.latest.game.privateRoomProgress,undefined);
  const own=before.progress.readTestProfile(studentLease);
  assert.equal(own.xp,10);
  assert.deepEqual(own.stats.hunt,{repairWins:1,verifiedRepairsInWins:3});
  assert.deepEqual(own.records.hunt,{bestRepairsInWin:3});
  assert.deepEqual(own.achievements,['hunt-team-repair']);
  assert.deepEqual(own.unlockedTitles,['hunt-technician']);
  assert.deepEqual(own.entitlementIds,['cosmetic.hunt-technician']);
  assert.equal(before.progress.readTestProfile(hunterLease).xp,0);

  const after=lab.authority(), reloaded=after.issue('test:technician'), settled=hub.checkpoint(code);
  const resumed=createAuthority(after.progress);
  assert.ok(resumed.restore(settled));
  const replayedView=peer(code,guest.welcome.ticket,resumed);
  resumed.tick();
  assert.equal(replayedView.latest.game.winner,'students');
  assert.deepEqual(after.progress.readTestProfile(reloaded),own);

  const rewind=createAuthority(after.progress);
  advance(active.savedAt-settled.savedAt);
  assert.ok(rewind.restore(active));
  peer(code,host.welcome.ticket,rewind);
  const replay=peer(code,guest.welcome.ticket,rewind);
  finishHuntRepairs(replay,ms=>{advance(ms);rewind.tick();});
  assert.equal(replay.latest.game.winner,'students');
  assert.deepEqual(after.progress.readTestProfile(reloaded),own);
});

test('legacy Hunt repairs and genuine modern Hunt losses do not grant a quota victory achievement', t => {
  const lab=testAccountLab(t), {progress,issue}=lab.authority();
  const lease=issue('test:uncredited');
  const legacy=fixture(false,{storage:progress,mode:'hunt',repair:false});
  assert.ok(legacy.hub.bindTestProfile(legacy.guest.socket,lease));
  legacy.begin(1);
  finishHuntRepairs(legacy.guest,legacy.advance,{repair:false});
  assert.equal(legacy.guest.latest.game.winner,'students');
  assert.equal(progress.readTestProfile(lease).xp,0);

  const loss=fixture(false,{storage:progress,mode:'hunt'});
  assert.ok(loss.hub.bindTestProfile(loss.guest.socket,lease));
  loss.begin(1);
  loss.guest.send('lid',{round:1,index:0});
  loss.advance(2100);
  loss.guest.send('panel',{round:1,index:0,switches:repairSequence(1)});
  loss.final();
  assert.deepEqual(loss.guest.latest.game.done,[0]);
  assert.equal(loss.guest.latest.game.winner,'monster');
  assert.equal(progress.readTestProfile(lease).xp,0);
});

const seekCovered = {id:'locker:seek-covered',entry:[0,1.62,1.3],threshold:[0,1.15,1.6]};
const seekEmpty = {id:'locker:seek-empty',entry:[0,1.62,.7],threshold:[0,1.15,.8]};
const seekLayout = {covers:[seekCovered,seekEmpty],doors:[]};

test('Seek awards a genuine occupied-cover inspection victory once, keeping account progress private', t => {
  const lab=testAccountLab(t), before=lab.authority();
  const seekerLease=before.issue('test:tracker'), hiderLease=before.issue('test:hider');
  const {host,guest,hub,begin,advance,createAuthority,peer}=fixture(false,{storage:before.progress,mode:'seek',layout:seekLayout});
  assert.ok(hub.bindTestProfile(host.socket,seekerLease));
  assert.ok(hub.bindTestProfile(guest.socket,hiderLease));
  begin(1);
  guest.send('cover-enter',{round:1,key:seekCovered.id});
  advance(100);
  assert.equal(guest.latest.game.myCover,seekCovered.id);
  const {code,ticket}=host.welcome, active=hub.checkpoint(code);
  assert.equal(host.latest.players.find(p=>p.id===guest.welcome.id).pose,null);
  assert.equal(host.latest.game.busyCovers,undefined);
  host.send('seek-inspect',{round:1,key:seekCovered.id}); // Wrong facing.
  advance(900);
  host.send('pose',{pose:[0,0,0,Math.PI]});
  host.send('seek-inspect',{round:1,key:seekEmpty.id});
  assert.equal(host.frames.findLast(f=>f.action==='seek-inspect')?.found,false);
  host.send('seek-inspect',{round:1,key:seekCovered.id}); // Not yet through cooldown.
  assert.equal(before.progress.readTestProfile(seekerLease).xp,0);
  assert.equal(guest.frames.findLast(f=>f.action==='seek-inspect'),undefined);
  advance(900);
  host.send('seek-inspect',{round:1,key:seekCovered.id});
  assert.equal(host.frames.findLast(f=>f.action==='seek-inspect')?.found,true);
  advance(50);
  assert.equal(host.latest.game.winner,'monster');
  assert.equal(host.latest.game.resultReason,'all-caught');
  assert.equal(guest.latest.players.find(p=>p.id===guest.welcome.id).pose,null);
  assert.equal(host.latest.game.privateRoomProgress,undefined);
  assert.equal(guest.latest.game.privateRoomProgress,undefined);
  const own=before.progress.readTestProfile(seekerLease);
  assert.equal(own.xp,10);
  assert.deepEqual(own.stats.seek,{inspectionWins:1,verifiedFindsInWins:1});
  assert.deepEqual(own.records.seek,{bestFindsInWin:1});
  assert.deepEqual(own.achievements,['seek-inspection-win']);
  assert.deepEqual(own.unlockedTitles,['seek-tracker']);
  assert.deepEqual(own.entitlementIds,['cosmetic.seek-track-pin']);
  assert.equal(before.progress.readTestProfile(hiderLease).stats.seek,undefined);
  assert.doesNotMatch(JSON.stringify(lab.read().rooms.get(active.game.privateProgress.incarnation)),new RegExp(guest.welcome.id+'|locker:'));

  const after=lab.authority(), readLease=after.issue('test:tracker'), finalized=hub.checkpoint(code);
  const restored=createAuthority(after.progress);
  assert.ok(restored.restore(finalized));
  const returned=peer(code,ticket,restored);
  restored.tick();
  assert.equal(returned.latest.game.winner,'monster');
  assert.equal(after.progress.readTestProfile(seekerLease),undefined);
  assert.deepEqual(after.progress.readTestProfile(readLease),own);

  const rewind=createAuthority(after.progress);
  advance(active.savedAt-finalized.savedAt);
  assert.ok(rewind.restore(active));
  const repeated=peer(code,ticket,rewind);
  peer(code,guest.welcome.ticket,rewind);
  repeated.send('pose',{pose:[0,0,0,Math.PI]});
  repeated.send('seek-inspect',{round:1,key:seekCovered.id});
  rewind.tick();
  assert.equal(repeated.latest.game.winner,'monster');
  assert.deepEqual(after.progress.readTestProfile(readLease),own);
});

test('Seek contact-only, idle and public outcomes earn no account achievement', t => {
  const lab=testAccountLab(t), {progress,issue}=lab.authority();
  const lease=issue('test:no-credit');
  const contact=fixture(false,{storage:progress,mode:'seek'});
  assert.ok(contact.hub.bindTestProfile(contact.host.socket,lease));
  contact.begin(1);
  contact.advance(350);
  contact.host.send('pose',{pose:[0,0,.4,Math.PI]});
  contact.advance(50);
  assert.equal(contact.host.latest.game.winner,'monster'); // Valid catch, but not an inspection.
  assert.equal(progress.readTestProfile(lease).xp,0);

  const idle=fixture(false,{storage:progress,mode:'seek'});
  assert.ok(idle.hub.bindTestProfile(idle.host.socket,lease));
  idle.begin(1);
  idle.final();
  assert.equal(idle.host.latest.game.winner,'students');
  assert.equal(progress.readTestProfile(lease).xp,0);

  const publicRoom=fixture(false,{storage:progress,mode:'seek',publicRoom:true});
  assert.equal(publicRoom.hub.bindTestProfile(publicRoom.host.socket,lease),false);
  assert.equal(publicRoom.hub.checkpoint(publicRoom.host.welcome.code).game.privateProgress,undefined);
});

test('Operators test-profile adapter consumes only bounded sealed counts from an injected authority', t => {
  const lab=testAccountLab(t), {issue,progress}=lab.authority();
  const recorder=issue('test:recorder'), idle=issue('test:idle');
  const a={id:'abcdef0123'}, b={id:'abcdef0124'};
  let qualify;
  const mode={create:()=>({phase:'wait',round:0}), command:()=>false,
    metaprogressionResult:(room,slot)=>slot===a.id ? qualify : null};
  assert.equal(withOperatorsTestAccountProgress(mode,undefined),mode);
  const rules=withOperatorsTestAccountProgress(mode,progress);
  const publicRoom={public:true}; publicRoom.game=rules.create(publicRoom);
  assert.equal(rules.bindTestProfile(publicRoom,a,recorder),false);
  const room={public:false}; room.game=rules.create(room);
  assert.equal(rules.bindTestProfile(room,a,recorder),true);
  assert.equal(rules.bindTestProfile(room,b,idle),true);
  room.game={phase:'filming',round:1,members:[a.id,b.id]};
  qualify={round:1,qualifiedClips:2};
  rules.tick(room,0);
  assert.equal(progress.readTestProfile(recorder).xp,0);
  room.game.phase='final';
  for (const result of [{round:2,qualifiedClips:2},{round:1,qualifiedClips:7},undefined]) {
    qualify=result;
    rules.tick(room,1);
    assert.equal(progress.readTestProfile(recorder).xp,0);
    assert.equal(lab.read().rooms.size,0);
  }
  qualify={round:1,qualifiedClips:2};
  lab.interrupt(); rules.tick(room,10);
  assert.equal(progress.readTestProfile(recorder).xp,0);
  qualify=null;
  room.game={phase:'filming',round:2,members:[a.id,b.id]};
  rules.tick(room,1009); assert.equal(progress.readTestProfile(recorder).xp,0);
  rules.tick(room,1010);
  const earned=progress.readTestProfile(recorder);
  assert.equal(earned.xp,5);
  assert.deepEqual(earned.stats.operators,{qualifiedRounds:1,qualifiedClips:2});
  assert.deepEqual(earned.records.operators,{bestQualifiedClips:2});
  assert.deepEqual(earned.achievements,['operators-accepted-clip']);
  assert.deepEqual(earned.unlockedTitles,['operators-field-recorder']);
  assert.deepEqual(earned.entitlementIds,['cosmetic.operators-tape-seal']);
  assert.equal(progress.readTestProfile(idle).xp,0);
  assert.doesNotMatch(JSON.stringify(room),/qualifiedClips|test:|incarnation/);
  room.game.phase='final'; rules.tick(room,2000);
  qualify={round:2,qualifiedClips:3}; rules.tick(room,3000);
  const restarted=lab.authority();
  assert.deepEqual(restarted.progress.readTestProfile(restarted.issue('test:recorder')),earned);
  const restored={public:false,game:structuredClone(room.game)};
  withOperatorsTestAccountProgress(mode,restarted.progress).tick(restored,4000);
  assert.deepEqual(restarted.progress.readTestProfile(restarted.issue('test:recorder')),earned);
});
