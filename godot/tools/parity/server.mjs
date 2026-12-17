import {spawn} from 'node:child_process';
const children=[];
export function stopPreviews(){
  for(const child of children.splice(0))child.kill();
}
export async function serve(dir,port){
  const url='http://127.0.0.1:'+port;
  // Do not use a pre-existing server from another checkout.
  if(await fetch(url+'/index.html',{signal:AbortSignal.timeout(700)}).then(()=>true,()=>false))
    throw Error('Preview port already in use: '+port);
  const proc=dir==='dist'?spawn('python3',['-m','http.server',String(port),'--bind','127.0.0.1','--directory',dir],
    {stdio:'ignore'}):spawn(process.execPath,['godot/tools/preview.mjs',dir],
    {stdio:'inherit',env:{...process.env,NIS_GODOT_PREVIEW_PORT:String(port)}});
  children.push(proc);
  let failed;
  proc.on('error',e=>{failed=e;});
  for(let i=0;i<80;++i){
    if(failed)throw failed;
    if(proc.exitCode!==null) throw Error('Preview exited '+proc.exitCode);
    try{if((await fetch(url+'/index.html',{signal:AbortSignal.timeout(700)})).ok)return url;}catch{}
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  throw Error('Preview startup timeout');
}
