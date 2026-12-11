import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {createTestAccountProgress} from '../room-test-profile.js';
import {openTestProfileSqlite} from './fixtures/test-profile-sqlite.js';

function expect(child,kind) {
  const promise=new Promise((resolve,reject)=>{
    const cleanup=()=>{child.off('message',message); child.off('error',fail); child.off('exit',exit);};
    const fail=error=>{cleanup();reject(error);};
    const exit=(code,signal)=>fail(new Error('Profile writer exited: '+(signal??code)));
    const message=value=>{
      if(value.kind==='error') return fail(new Error(value.error));
      if(value.kind===kind) {cleanup();resolve(value);}
    };
    child.on('message',message); child.on('error',fail); child.on('exit',exit);
  });
  // Sibling waiters can fail before the caller awaits this one.
  promise.catch(()=>{});
  return promise;
}

test('isolated SQLite profile tolerates concurrent processes, writer loss and reopened owner-only reads',{timeout:30000},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'nis-test-profile-')), file=join(dir,'profiles.sqlite');
  let store=openTestProfileSqlite(file);
  const workers=[];
  t.after(async()=>{
    for(const child of workers) if(child.exitCode===null && child.signalCode===null){
      const exit=once(child,'exit'); child.kill('SIGKILL'); await exit;
    }
    store?.close();
    rmSync(dir,{recursive:true,force:true});
  });
  const recorder=Object.freeze({}), other=Object.freeze({});
  const lease={id:crypto.randomUUID(),subject:'test:recorder',expiresAt:2000};
  const otherLease={id:crypto.randomUUID(),subject:'test:other',expiresAt:2000};
  const authority=()=>createTestAccountProgress({db:store,now:()=>1000,
    verifySession:handle=>handle===recorder?lease:handle===other?otherLease:undefined});
  const slot='abcdef0123';
  const fact=(room,clips)=>({incarnation:room,round:1,mode:'operators',winner:'recorded',resultReason:'review',
    facts:[{key:[room,1,slot,'operators-accepted-clip',1],id:crypto.randomUUID(),won:false,qualifiedClips:clips}]});
  const [one,two,three,four]=Array.from({length:4},()=>crypto.randomUUID());
  for(const room of [one,two,three,four]) assert.ok(authority().bindTestSlot(room,slot,recorder));
  store.close(); store=null;
  const entry=fileURLToPath(new URL('./fixtures/test-profile-sqlite-child.js',import.meta.url));
  async function writer(){
    const child=fork(entry,[file],{execArgv:[]}); workers.push(child);
    await expect(child,'ready'); return child;
  }
  const a=await writer(),b=await writer();
  async function race(left,right,label){
    const gate=join(dir,label),entered=expect(a,'in-transaction'),aDone=expect(a,'settled');
    a.send({fact:left,gate}); await entered;
    const contended=expect(b,'contended'),bDone=expect(b,'settled');
    b.send({fact:right,checkLock:true}); await contended;
    writeFileSync(gate,'release');
    return (await Promise.all([aDone,bDone])).map(value=>value.changed);
  }
  assert.deepEqual(await race(fact(one,2),fact(one,3),'duplicate'),[true,false]);
  assert.deepEqual(await race(fact(two,3),fact(three,1),'independent'),[true,true]);
  const lost=fact(four,4), began=expect(a,'in-transaction');
  a.send({fact:lost,gate:join(dir,'never-release')}); await began;
  const dead=once(a,'exit'); a.kill('SIGKILL'); await dead;
  store=openTestProfileSqlite(file);
  assert.equal(authority().readTestProfile(recorder).xp,15);
  store.close(); store=null;
  const retry=expect(b,'settled'); b.send({fact:lost}); assert.equal((await retry).changed,true);
  store=openTestProfileSqlite(file);
  assert.equal(authority().sealRound(lost),false);
  const own=authority().readTestProfile(recorder);
  assert.equal(own.xp,20);
  assert.deepEqual(own.stats.operators,{qualifiedRounds:4,qualifiedClips:10});
  assert.deepEqual(own.records.operators,{bestQualifiedClips:4});
  assert.equal(authority().readTestProfile(other).xp,0);
  assert.equal(authority().readTestProfile({...lease}),undefined);
  assert.doesNotMatch(JSON.stringify(own),/test:|abcdef0123/);
  assert.throws(()=>store.transaction(draft=>{draft.accounts.clear();throw new Error('abort');}),/abort/);
  assert.ok(authority().revokeTestSession(recorder));
  store.close(); store=openTestProfileSqlite(file);
  assert.equal(authority().readTestProfile(recorder),undefined);
  assert.equal(authority().readTestProfile(other).xp,0);
  assert.equal(store.read().accounts.get(lease.subject).xp,20);
  const restarted=await writer();
  const revoked=expect(restarted,'read'); restarted.send({readLease:lease});
  assert.equal((await revoked).view,undefined);
  const renewed=expect(restarted,'read'); restarted.send({readLease:{...lease,id:crypto.randomUUID()}});
  assert.deepEqual((await renewed).view,own);
});
