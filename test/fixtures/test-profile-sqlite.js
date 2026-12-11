import {closeSync,openSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {deserialize,serialize} from 'node:v8';

// Synthetic accounts only; requires a dedicated private directory on a local filesystem.
export function openTestProfileSqlite(file) {
  closeSync(openSync(file,'a',0o600));
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout=10000; PRAGMA synchronous=FULL; BEGIN IMMEDIATE');
    db.exec('CREATE TABLE IF NOT EXISTS state (slot INTEGER PRIMARY KEY CHECK(slot=1), version INTEGER NOT NULL CHECK(version=1), payload BLOB NOT NULL) STRICT');
    db.prepare('INSERT OR IGNORE INTO state VALUES (1,1,?)').run(serialize({rooms:new Map(),bindings:new Map(),accounts:new Map()}));
    db.exec('COMMIT');
    const get=db.prepare('SELECT version,payload FROM state WHERE slot=1');
    const put=db.prepare('UPDATE state SET payload=? WHERE slot=1 AND version=1');
    function read() {
      const row=get.get();
      if(row?.version!==1) throw new Error('Incompatible test profile state');
      const state=deserialize(row.payload);
      if (![state?.rooms,state?.bindings,state?.accounts].every(x=>x instanceof Map) ||
          (state.revokedLeases!==undefined && !(state.revokedLeases instanceof Set))) throw new Error('Invalid test profile state');
      return state;
    }
    return {read, close:()=>db.close(), transaction(update) {
      // Serialize the read, evidence seal, high-water mark, and update across processes.
      db.exec('BEGIN IMMEDIATE');
      try {
        const state=read(), changed=update(state);
        if (typeof changed!=='boolean') throw new TypeError('Expected a synchronous boolean transaction');
        if (!changed) {db.exec('ROLLBACK'); return false;}
        if (put.run(serialize(state)).changes!==1) throw new Error('Missing test state');
        db.exec('COMMIT');
        return true;
      } catch(error) {
        try {db.exec('ROLLBACK');} catch { /* Preserve original error. */ }
        throw error;
      }
    }};
  } catch(error) {
    db.close();
    throw error;
  }
}
