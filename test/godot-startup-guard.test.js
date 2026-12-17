import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { patchGodotStartup, prepareGodotStartup } from '../tools/godot-startup-guard.mjs';

const source = readFileSync(new URL('../dist/godot/index.js', import.meta.url),'utf8');
const timeoutName = {name:'NISStartupTimeout'};
const header = [0,97,115,109,1,0,0,0];
const payload = [[0,97],[115,109,1,0,0],[0,31,77,21],[13]];
const response = chunks => new Response(new ReadableStream({start(c) {
  for (const p of chunks) c.enqueue(Uint8Array.from(p));
  c.close();
}}));
async function readAll(reader) {
  const out = [];
  for (;;) {
    const {value,done}=await reader.read();
    if (done) return out;
    out.push(...value);
  }
}

test('startup hook is a strict, deterministic patch of the actual Godot loader',()=>{
  const adapted = patchGodotStartup(source);
  assert.doesNotThrow(()=>new vm.Script(adapted));
  assert.equal(patchGodotStartup(adapted),adapted);
  assert.throws(()=>patchGodotStartup(adapted,{idleMs:40,maxMs:70}),/pristine/);
  assert.throws(()=>patchGodotStartup(source,{idleMs:70,maxMs:40}),/deadline/);
  assert.throws(()=>patchGodotStartup('let Engine={};'),/updating/);
});

test('validate the WASM header without mutating, losing, or duplicating streamed bytes',async ()=>{
  const all = payload.flat();
  const opt = {idleMs:500,maxMs:2000};
  let requests=0;
  const transfer=await prepareGodotStartup('index.wasm',all.length,opt,async (name,req)=>{
    requests++;
    assert.equal(name,'index.wasm');
    assert.equal(req.redirect,'error');
    assert.equal(req.credentials,'same-origin');
    return response(payload);
  });
  assert.deepEqual(await readAll(transfer.reader),all);
  await transfer.failure;
  assert.equal(requests,1);
  await assert.rejects(prepareGodotStartup('index.wasm',20,opt, async()=>response([[0,0,0,0]])),{name:'NISStartupInvalidAsset',message:/Invalid WebAssembly header/});
  await assert.rejects(prepareGodotStartup('index.wasm',0,opt, async()=>response([[0,97,115,109]])),/Incomplete WebAssembly header/);
});

test('a short or oversized decoded bootstrap response never counts as a successful transfer',async ()=>{
  const opts={idleMs:300,maxMs:600};
  const short=await prepareGodotStartup('index.pck',3,opts,async()=>response([[1,2]]));
  await assert.rejects(readAll(short.reader),/Incomplete Godot startup file/);
  await assert.rejects(short.failure,/Incomplete Godot startup file/);
  const oversized=await prepareGodotStartup('index.pck',2,opts,async()=>response([[1,2,3]]));
  await assert.rejects(oversized.reader.read(),/Oversized Godot startup file/);
  await assert.rejects(prepareGodotStartup('index.pck',2,opts,async()=>new Response(null,{status:503})),
    {name:'NISStartupUnavailable'});
});

test('a missing response aborts and reports a startup deadline even if fetch ignores its signal',async ()=>{
  let signal;
  const got = prepareGodotStartup('index.wasm',8,{idleMs:20,maxMs:100},(_name,opt)=>{
    signal=opt.signal;
    return new Promise(()=>{});
  });
  await assert.rejects(got,timeoutName);
  assert.ok(signal.aborted);
  assert.equal(signal.reason.name,'NISStartupTimeout');
});

test('a stalled body rejects both the reader and compiler-notification channel',async ()=>{
  let signal, closed=0;
  const opts={idleMs:25,maxMs:250};
  const info=await prepareGodotStartup('index.wasm',10,opts,async (_name,request)=>{
    signal=request.signal;
    return new Response(new ReadableStream({
      start(c) {c.enqueue(Uint8Array.from(header));},
      cancel(){closed++;},
    }));
  });
  assert.deepEqual([...((await info.reader.read()).value)],header);
  await assert.rejects(info.reader.read(),timeoutName);
  await assert.rejects(info.failure,timeoutName);
  assert.equal(closed,1);
  assert.ok(signal.aborted);
});

test('ongoing bytes refresh the idle budget but cannot extend the absolute budget', async (t)=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let signal, controller, closed=0;
  const info=await prepareGodotStartup('index.pck',5000,{idleMs:100,maxMs:140},async (_name,request)=>{
    signal=request.signal;
    return new Response(new ReadableStream({
      start(c){controller=c;},
      cancel(){closed++;},
    }));
  });
  t.mock.timers.tick(60);
  controller.enqueue(Uint8Array.of(5));
  assert.deepEqual([...(await info.reader.read()).value],[5]);
  t.mock.timers.tick(60);
  controller.enqueue(Uint8Array.of(6));
  assert.deepEqual([...(await info.reader.read()).value],[6]);
  t.mock.timers.tick(20);
  await assert.rejects(info.failure,timeoutName);
  assert.equal(closed,1);
  assert.ok(signal.aborted);
});

test('exact Engine init forwards timeout or truncated WASM before the compiler can hang',async ()=>{
  const js=patchGodotStartup(source,{idleMs:30,maxMs:160});
  for(const phase of ['stall','short']){
    let n=0;
    const context={
      Response,ReadableStream,WebAssembly,AbortController,URL,performance,
      fetch:async()=>{n++;return new Response(new ReadableStream({start(c){
          c.enqueue(Uint8Array.from(header)); if(phase==='short')c.close();
      }}),{headers:{'Content-Type':'application/wasm'}})},
      location:{href:'https://test.local/godot/index.html'},window:{},
      document:{currentScript:{src:'https://test.local/godot/index.js'}},
      TextDecoder,TextEncoder,console,setTimeout,clearTimeout,clearInterval,setInterval,
      requestAnimationFrame(cb){return setTimeout(cb,5);},
    };
    context.self=context.window;
    context.window.location=context.location;
    const Engine=vm.runInNewContext(js+'\nEngine',context);
    const instance=new Engine({executable:'index',fileSizes:{'index.wasm':100}});
    await assert.rejects(instance.init('index'),phase==='stall'?timeoutName:/Incomplete Godot startup file/);
    assert.equal(n,1,'streaming timeout should not silently start a fresh fetch');
  }
});
