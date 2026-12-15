import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createStreamingPlan,validateStreamingPlan} from '../streaming-plan.js';

const hash = data => createHash('sha256').update(data).digest('hex');
const geometry = {sha256:hash('school'),bytes:10_000_000};
const map = {version:hash('map'),geometry,defaultSpawnId:'atrium',spawns:[
  {id:'atrium',position:[0,4,0]}, {id:'lounge',position:[90,4,0]}
]};
const pin = geometry.sha256.slice(0,16);
const base = 'maps/stream-' + pin + '/';
const index = 'maps/stream-v1-' + pin + '.json';
function fixture() {
  const files = new Map();
  const store = (url,data) => {
    files.set(url,data);
    return {url,bytes:data.length,sha256:hash(data)};
  };
  const data = Buffer.from('resident core');
  const core = store(base+'core-'+hash(data).slice(0,24)+'.glb',data);
  core.parts = [store(core.url+'.part0',data)];
  const lighting = ['school-field-' + pin + '-r2.bin','floor-light-f1.png',
    'floor-light-f2.png','floor-light-f3.png','floor-irradiance.json','night-panels.png']
    .map(url => store(url,Buffer.from('light')));
  const chunks = [0,20,21,45,70,90,140].map((x,i) => {
    const image=Buffer.from('original '+i);
    return {...store(base+'image-'+hash(image).slice(0,24)+'.jpg',image),
      mimeType:'image/jpeg', images:[i],bounds:[[x,9,0,x+1,12,1]]};
  });
  const manifest = {schemaVersion:1,mapVersion:map.version,geometrySha256:geometry.sha256,
    sourceBytes:geometry.bytes,core,chunks,lighting};
  files.set(index,JSON.stringify(manifest));
  return {manifest,files};
}

test('manifest rejects crossed releases, unsafe URLs, bad bounds, conflicting slots and invalid sizes',()=>{
  for (const change of [
    m=>m.geometrySha256=hash('other'), m=>m.mapVersion=hash('other'), m=>m.sourceBytes++,
    m=>m.core.url='//example.com/map.glb', m=>m.core.parts[0].bytes++,
    m=>m.chunks[0].url='../different', m=>m.chunks[0].mimeType='text/html',
    m=>m.chunks[0].images=[1], m=>m.chunks[0].bytes=0, m=>m.chunks[0].bytes=geometry.bytes+1,
    m=>m.chunks[0].bounds=[], m=>m.chunks[0].bounds[0][0]=2, m=>m.chunks[0].bounds[0][0]=NaN,
    m=>m.lighting.pop()
  ]) {
    const {manifest}=fixture();
    change(manifest);
    assert.throws(()=>validateStreamingPlan(map,manifest),/manifest/);
  }
});

test('preloads local floors, adds only nearby or upcoming detail, and never drains distant rooms',async t=>{
  const {files,manifest}=fixture();
  const requested=[];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    requested.push({url,priority:options.priority});
    return new Response(files.get(url));
  });
  const progress=[];
  const plan=await createStreamingPlan(map,'atrium',{report:p=>progress.push(p)});
  assert.equal(progress.at(-1),1);
  assert.deepEqual(requested.map(r=>r.url),[index,manifest.core.url+'.part0']);
  assert.equal(Buffer.from(plan.core).toString(),'resident core');
  plan.core=null;
  const applied=[];
  let busy=false;
  const camera={x:0,z:0};
  async function apply(chunk,bytes,signal) {
    assert.equal(signal.aborted,false);
    assert.equal(busy,false);
    busy=true;
    assert.equal(hash(Buffer.from(bytes)),chunk.sha256);
    await new Promise(resolve=>setTimeout(resolve,1));
    applied.push(...chunk.images);
    busy=false;
  }
  await plan.preload(apply);
  assert.deepEqual([...applied].sort(),[0,1]);
  assert.equal(plan.pending(),5);
  assert.equal(await plan.replenish(apply,camera,{x:0,z:0}),false);
  assert.equal(await plan.replenish(apply,camera,{x:2.4,z:0}),true);
  assert.equal(await plan.replenish(apply,camera,{x:2.4,z:0}),false);
  camera.x=90;
  assert.equal(await plan.replenish(apply,camera,{x:0,z:0}),true);
  assert.equal(await plan.replenish(apply,camera,{x:0,z:0}),true);
  assert.equal(await plan.replenish(apply,camera,{x:0,z:0}),false);
  assert.deepEqual(requested.filter(r=>r.priority==='low').map(r=>r.url),
    [2,5,4].map(i=>manifest.chunks[i].url));
  assert.equal(plan.pending(),2);
  await plan.preload(apply,'lounge');
  assert.equal(requested.length,7);
  plan.dispose();
  await assert.rejects(plan.preload(apply), /disposed/);
});

test('stop aborts pending requests; later preload can recover and unknown multiplayer position requests all',async t=>{
  const {files,manifest}=fixture();
  let aborted=0, block=true;
  t.mock.method(globalThis,'fetch',async (url,{signal})=>{
    if (block && url.endsWith('.jpg')) {
      return await new Promise((resolve,reject)=>signal.addEventListener('abort',()=>{
        aborted++;
        reject(new DOMException('Stopped','AbortError'));
      }));
    }
    return new Response(files.get(url));
  });
  const plan=await createStreamingPlan(map);
  const old=plan.preload(()=>assert.fail('stale upload'));
  plan.stop();
  await assert.rejects(old,{name:'AbortError'});
  assert.equal(aborted,2);
  assert.equal(plan.pending(),manifest.chunks.length);
  block=false;
  await plan.preload(()=>{},'*');
  assert.equal(plan.pending(),0);
});

test('part interruption resumes from verified offset; corrupted or failed upload never becomes resident',async t=>{
  const {files,manifest:{core,chunks}}=fixture();
  let interrupted=false, corrupt=true;
  t.mock.method(globalThis,'fetch',async (url,{headers})=>{
    const bytes=files.get(url);
    if (url===core.url+'.part0') {
      if (!interrupted) {
        interrupted=true;
        return new Response(bytes.subarray(0,3));
      }
      assert.equal(headers.Range,'bytes=3-');
      return new Response(bytes.subarray(3),{status:206,headers:{'Content-Range':'bytes 3-12/13'}});
    }
    if (url===chunks[0].url && corrupt) return new Response(Buffer.alloc(bytes.length));
    return new Response(bytes);
  });
  const plan=await createStreamingPlan(map);
  await assert.rejects(plan.preload(()=>{}),/hash/);
  assert.ok(plan.pending()>0);
  corrupt=false;
  await assert.rejects(plan.preload(()=>{throw Error('decode failed');}),/decode/);
  let count=0;
  await plan.preload(()=>count++,'*');
  assert.ok(count>0);
  assert.equal(plan.pending(),0);
});

test('only an absent manifest allows fallback, never after core transfer starts',async t=>{
  const {files}=fixture();
  t.mock.method(globalThis,'fetch',async url=>new Response('',{status:404}));
  await assert.rejects(createStreamingPlan(map),{code:'STREAM_UNAVAILABLE'});
  globalThis.fetch.mock.mockImplementation(async url=>url===index ? new Response(files.get(url)) : new Response('',{status:404}));
  await assert.rejects(createStreamingPlan(map),/Invalid asset response/);
  assert.equal(globalThis.fetch.mock.callCount(),5);
});

test('RC07 refuses a receiver table altered after export before requesting any core bytes',async t=>{
  const {manifest}=fixture();
  const sha256='dd9b24c8d628e0aac8775b1f3d6ed13881e957d46869c39babedc2abccd8f5da';
  manifest.geometrySha256=sha256;
  manifest.chunks.pop();
  t.mock.method(globalThis,'fetch',async ()=>new Response(JSON.stringify(manifest)));
  await assert.rejects(createStreamingPlan({...map,geometry:{...geometry,sha256}}),/hash/);
  assert.equal(globalThis.fetch.mock.callCount(),1);
});

test('a poisoned cache is bypassed on checksum retry without a second full map request',async t=>{
  const {files,manifest:{chunks}}=fixture();
  const attempts=[];
  t.mock.method(globalThis,'fetch',async (url,{cache})=>{
    const data=files.get(url);
    if (url===chunks[0].url) {
      attempts.push(cache);
      if (cache !== 'reload') return new Response(Buffer.alloc(data.length));
    }
    return new Response(data);
  });
  const plan=await createStreamingPlan(map);
  await plan.preload(()=>{});
  assert.deepEqual(attempts,['default','reload']);
});

test('one optional fetch at a time; pausing cancels and preserves the initial mip',async t=>{
  const {files,manifest}=fixture();
  let block = true, requests = 0;
  t.mock.method(globalThis,'fetch',async (url,{signal,priority})=>{
    if (priority === 'low') {
      requests++;
      if (block) return await new Promise((resolve,reject)=>signal.addEventListener('abort',()=>{
        reject(new DOMException('Stopped','AbortError'));
      }));
    }
    return new Response(files.get(url));
  });
  const plan=await createStreamingPlan(map);
  const point={x:0,z:0}, velocity={x:2.4,z:0};
  const old=plan.replenish(()=>assert.fail('cancelled apply'),point,velocity);
  assert.equal(await plan.replenish(()=>assert.fail('overlapping apply'),point,velocity),false);
  plan.stop();
  assert.equal(await old,false);
  assert.equal(requests,1);
  assert.equal(plan.pending(),manifest.chunks.length);
  block=false;
  assert.equal(await plan.replenish(()=>{},point,velocity),true);
  assert.equal(plan.pending(),manifest.chunks.length-1);
});

test('a corrupt optional tile does not retry every frame; re-entry can try again',async t=>{
  const {files,manifest}=fixture();
  let attempts=0;
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if (url===manifest.chunks[0].url && options.priority==='low') {
      attempts++;
      return new Response(Buffer.alloc(files.get(url).length));
    }
    return new Response(files.get(url));
  });
  const plan=await createStreamingPlan(map);
  const errors=[];
  const run=()=>plan.replenish(()=>{}, {x:0,z:0},{x:0,z:0},error=>errors.push(error));
  assert.equal(await run(),false);
  assert.equal(await run(),true); // A nearby valid tile can still load.
  assert.equal(await run(),false);
  assert.equal(attempts,3);
  assert.equal(errors.length,1);
  plan.resetDetailFailures();
  assert.equal(await run(),false);
  assert.equal(attempts,6);
  assert.equal(errors.length,2);
});
