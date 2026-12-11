import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,stat,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {deserialize} from 'node:v8';
import {openOperatorsCheckpoint} from '../tools/operators-lan-checkpoint.mjs';

test('opt-in LAN checkpoint writes at most two non-lobby private Operators rooms and restores independent state',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'nis-checkpoint-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const path=join(directory,'save.bin'), repo=resolve('.');
  const rooms=new Map();
  for (const [code,mode,phase,list] of [['A','operators','filming',false],['B','operators','final',false],
    ['C','operators','final',false],['D','operators','wait',false],['E','chaos','round',true]]) {
    rooms.set(code,{code,mode,public:list,game:{phase,school:{doors:new Map([['door',1]])}}});
  }
  const restored=[], hub={rooms,checkpoint:code=>structuredClone(rooms.get(code)),restore:room=>restored.push(room)};
  const save=await openOperatorsCheckpoint(hub,path,repo);
  await save();
  rooms.get('A').game.school.doors.set('door',-1);
  assert.equal((await stat(path)).mode & 0o777,0o600);
  assert.deepEqual(deserialize(await readFile(path)).rooms.map(r=>r.code),['A','B']);
  await openOperatorsCheckpoint(hub,path,repo);
  assert.equal(restored[0].game.school.doors.get('door'),1);
  await chmod(path,0o644);
  await assert.rejects(openOperatorsCheckpoint(hub,path,repo),/Invalid private/);
});
