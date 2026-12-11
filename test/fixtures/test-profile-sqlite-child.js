import {existsSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createTestAccountProgress} from '../../room-test-profile.js';
import {openTestProfileSqlite} from './test-profile-sqlite.js';
const file=process.argv[2], db=openTestProfileSqlite(file), sleeper=new Int32Array(new SharedArrayBuffer(4));
process.on('message',({fact,gate,checkLock,readLease})=>{
  try {
    if(readLease) {
      // Private trusted fixture IPC, not input from a room peer.
      const handle=Object.freeze({});
      const readApi=createTestAccountProgress({db,now:()=>1000,verifySession:key=>key===handle?readLease:undefined});
      process.send({kind:'read',view:readApi.readTestProfile(handle)});
      return;
    }
    if(checkLock) {
      const probe=new DatabaseSync(file);
      try {
        let locked=false;
        try {probe.exec('PRAGMA busy_timeout=0; BEGIN IMMEDIATE; ROLLBACK');}
        catch(error) {if(error.errcode!==5) throw error; locked=true;}
        if(!locked) throw new Error('No competing write lock');
      } finally {probe.close();}
      process.send({kind:'contended'});
    }
    const profile=createTestAccountProgress({verifySession:()=>undefined,now:()=>1000,db:{read:db.read,transaction(update){
      return db.transaction(draft=>{
        const changed=update(draft);
        if(gate) {
          process.send({kind:'in-transaction'});
          const until=Date.now()+6000;
          while(!existsSync(gate)) {
            if(Date.now()>=until) throw new Error('Timed out waiting for write gate');
            Atomics.wait(sleeper,0,0,10);
          }
        }
        return changed;
      });
    }}});
    process.send({kind:'settled',changed:profile.sealRound(fact)});
  } catch(error) {process.send({kind:'error',error:String(error)});}
});
process.on('disconnect',()=>db.close());
process.send({kind:'ready'});
