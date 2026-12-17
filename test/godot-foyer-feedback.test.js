import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { startupFailureCopy } from '../godot/tools/foyer/startup-feedback.js';

const entry = readFileSync(new URL('../godot/tools/foyer/entrance.js',import.meta.url),'utf8')
  .replace(/^import .*;\n/gm,'');
const styleNode = () => ({
  dataset:{}, style:{}, attrs:{}, hidden:false, textContent:'',
  focus(){this.focused=true;}, remove(){this.removed=true;},
  setAttribute(k,v){this.attrs[k]=v;},
});
function foyer(lang) {
  const elements = Object.fromEntries(['canvas','status','message','progress','percent','retry','bar','legacy-entry'].map(id=>[id,styleNode()]));
  const {canvas,status,message,retry,progress,percent} = elements;
  retry.hidden=true;
  let update, reject, resolve, reloads=0, token=0;
  const clock=new Map();
  const observers=[];
  const env={
    AbortController, startupFailureCopy, NIS_GODOT_CONFIG:{},
    engine:{}, animate(){assert.fail('reduced motion animation');},
    createScope(){return {add(){},revert(){}};},
    matchMedia(){return {matches:true,addEventListener(){}};},
    document:{hidden:false,documentElement:{lang:'ru'},addEventListener(){},getElementById:id=>elements[id]},
    location:{reload(){reloads++;}},
    localStorage:{getItem:key=>key==='nis-language'?lang:null,setItem(){}},
    Engine:class {
      static getMissingFeatures(){return [];}
      startGame({onProgress}){
        update=onProgress;
        return new Promise((yes,no)=>{resolve=yes;reject=no;});
      }
    },
    MutationObserver:class {
      constructor(cb){this.cb=cb;observers.push(this);}
      observe(){}
      disconnect(){}
    },
    setTimeout(fn,delay){assert.equal(delay,60000);clock.set(++token,fn);return token;},
    clearTimeout(id){clock.delete(id);},
  };
  vm.runInNewContext(entry,env);
  return {canvas,status,message,retry,progress,percent, elements, env, clock, update, reject, resolve, observers,
    watchdog(){assert.equal(clock.size,1);[...clock.values()][0]();}, reloads:()=>reloads};
}
const eventLoop = () => new Promise(resolve=>setImmediate(resolve));
const error = name => Object.assign(new Error('internal path /private/must-not-display'),{name});

test('localized startup copy is based on a stable error kind and never shows raw diagnostic details',()=>{
  for(const en of [false,true]){
    const asset=startupFailureCopy(error('NISStartupInvalidAsset'),en);
    const timeout=startupFailureCopy(error('NISStartupTimeout'),en);
    const service=startupFailureCopy(error('NISStartupUnavailable'),en);
    const compile=startupFailureCopy(error('CompileError'),en);
    assert.match(asset,en?/incomplete or damaged/:/повреждён/);
    assert.match(timeout,en?/download stalled/:/Скачивание остановилось/);
    assert.match(service,en?/files are unavailable/:/Файлы игры недоступны/);
    assert.match(compile,en?/engine could not start/:/Движок не запустился/);
    assert.ok(![asset,timeout,service,compile,startupFailureCopy(error('unknown'),en)].join().includes('/private/'));
  }
});

test('terminal failure keeps Retry visible despite new bytes from the other boot file',async ()=>{
  for(const lang of ['ru','en']){
    const ui=foyer(lang);
    ui.update(5,100);
    ui.reject(error('NISStartupInvalidAsset'));
    await eventLoop();
    const saved=ui.message.textContent;
    assert.match(saved,lang==='en'?/incomplete or damaged/:/повреждён/);
    assert.equal(ui.retry.hidden,false);
    assert.equal(ui.progress.hidden,true);
    assert.equal(ui.clock.size,0);
    ui.update(40,100);
    ui.update(100,100);
    assert.equal(ui.message.textContent,saved);
    assert.equal(ui.retry.hidden,false);
    assert.equal(ui.percent.hidden,true);
    assert.equal(ui.clock.size,0);
    ui.retry.onclick();
    assert.equal(ui.retry.disabled,true);
    assert.equal(ui.reloads(),1);
  }
});

test('a soft watchdog restores progress if bytes resume, then a confirmed failure remains terminal',async ()=>{
  const ui=foyer('en');
  ui.update(15,100);
  ui.watchdog();
  assert.match(ui.message.textContent,/taking longer/);
  assert.equal(ui.retry.hidden,false);
  ui.update(23,100);
  assert.equal(ui.retry.hidden,true);
  assert.equal(ui.progress.hidden,false);
  assert.equal(ui.percent.textContent,'23%');
  assert.equal(ui.clock.size,1);
  ui.watchdog();
  ui.reject(error('NISStartupTimeout'));
  await eventLoop();
  assert.match(ui.message.textContent,/download stalled/);
  ui.update(90,100);
  assert.equal(ui.retry.hidden,false);
  assert.match(ui.message.textContent,/download stalled/);
});

test('real readiness can end an old watchdog warning and restores canvas focus',()=>{
  const ui=foyer('ru');
  ui.watchdog();
  ui.canvas.dataset.nisPage='main';
  ui.observers[1].cb();
  assert.equal(ui.status.removed,true);
  assert.equal(ui.canvas.inert,false);
  assert.equal(ui.canvas.focused,true);
});
