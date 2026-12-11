// Explicit local QA only. This single-process file is private, trusted local
// state (it contains room tickets); it is not accepted over any HTTP route.
import {randomBytes} from 'node:crypto';
import {constants} from 'node:fs';
import {open,realpath,rename,stat,unlink} from 'node:fs/promises';
import {basename,dirname,isAbsolute,join,relative,sep} from 'node:path';
import {serialize,deserialize} from 'node:v8';

const cap=2*1024*1024;
export async function openOperatorsCheckpoint(hub,path,repo) {
  if (!isAbsolute(path)) throw new Error('Use an absolute Operators checkpoint path');
  const directory=await realpath(dirname(path));
  path=join(directory,basename(path));
  const info=await stat(directory);
  const outside=relative(await realpath(repo),path);
  if (!info.isDirectory() || (info.mode & 0o077)!==0 || !outside.startsWith('..'+sep)) {
    throw new Error('Use an absolute Operators checkpoint path outside the project in a private local directory');
  }
  let source;
  try { source=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW); }
  catch (error) { if (error.code!=='ENOENT') throw error; }
  if (source) {
    try {
      const info=await source.stat();
      if (!info.isFile() || info.size>cap || (info.mode & 0o077)!==0) throw new Error('Invalid private Operators checkpoint file');
      const {version,rooms}=deserialize(await source.readFile());
      if (version!==1 || !Array.isArray(rooms) || rooms.length>2 || rooms.some(room=>room?.mode!=='operators' || room.public)) {
        throw new Error('Invalid Operators checkpoint envelope');
      }
      for (const room of rooms) hub.restore(room); // expired/wrong map is not restored
    } finally { await source.close(); }
  }
  let busy=false;
  return async function save() {
    if (busy) return;
    busy=true;
    const temp=dirname(path)+sep+'.operators-'+randomBytes(12).toString('hex');
    let handle,created=false;
    try {
      const rooms=[...hub.rooms.values()].filter(room=>room.mode==='operators' && !room.public && room.game.phase!=='wait')
        .slice(0,2).map(room=>hub.checkpoint(room.code));
      const bytes=serialize({version:1,rooms});
      if (bytes.length>cap) throw new Error('Operators checkpoint exceeds the 2 MiB limit');
      handle=await open(temp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL,0o600);
      created=true;
      await handle.writeFile(bytes);
      await handle.sync();
      await handle.close();
      handle=null;
      await rename(temp,path);
      created=false;
    } finally {
      try {
        await handle?.close();
        if (created) await unlink(temp);
      } finally { busy=false; }
    }
  };
}
