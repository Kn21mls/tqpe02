import {test, expect} from '@playwright/test';
import {build} from 'esbuild';

test('school effects are capped in real WebAudio and mute frees voices', async ({page}) => {
  const bundle = await build({
    entryPoints: ['school-audio.js'], format: 'iife', globalName: 'nisAudio',
    bundle: true, write: false,
  });
  await page.goto('about:blank');
  await page.setContent('<button>Unlock audio</button>');
  await page.addScriptTag({content: bundle.outputFiles[0].text});
  await page.evaluate(() => {
    window.voiceCounts = {started: 0, stopped: 0, disconnected: 0};
    const prototype = AudioBufferSourceNode.prototype;
    for (const [method, counter] of Object.entries({start: 'started', stop: 'stopped', disconnect: 'disconnected'})) {
      const original = prototype[method];
      prototype[method] = function (...args) {
        window.voiceCounts[counter]++;
        return original.apply(this, args);
      };
    }
    document.querySelector('button').onclick = () => {
      window.nisAudio.setSchoolAudio(true);
      window.nisAudio.unlockSchoolAudio();
    };
  });
  await page.getByRole('button', {name: 'Unlock audio'}).click();
  await expect.poll(async () => page.evaluate(() => {
    window.nisAudio.playImpact();
    return window.voiceCounts.started;
  })).toBe(1);
  await expect.poll(() => page.evaluate(() => window.voiceCounts.disconnected)).toBe(1);
  const result = await page.evaluate(() => {
    const before = {...window.voiceCounts};
    for (let index = 0; index < 40; index++) window.nisAudio.playImpact();
    const normal = window.voiceCounts.started - before.started;
    for (let index = 0; index < 4; index++) {
      window.nisAudio.playSpark({point: {x: 4, y: 1.3, z: -3}, blocked: false});
    }
    const important = window.voiceCounts.started - before.started - normal;
    const evicted = window.voiceCounts.stopped - before.stopped;
    window.nisAudio.setCoverAudio(true);
    window.nisAudio.setSchoolAudio(false);
    window.nisAudio.playStep();
    return {...window.voiceCounts, before, normal, important, evicted};
  });
  expect(result.normal).toBe(10);
  expect(result.important).toBe(4);
  expect(result.evicted).toBe(2);
  expect(result.started - result.before.started).toBe(14);
  expect(result.stopped - result.before.stopped).toBe(14);
  expect(result.disconnected - result.before.disconnected).toBe(14);
});


test('the World Hunt spark drives a positioned, occluded WebAudio voice', async ({page}) => {
  const bundle = await build({
    entryPoints: ['school-audio.js'], format: 'iife', globalName: 'nisAudio',
    bundle: true, write: false,
  });
  await page.setContent('<button>Enable audio</button>');
  await page.addScriptTag({content: bundle.outputFiles[0].text});
  await page.evaluate(() => {
    const panners = [], filters = [];
    const createPanner = AudioContext.prototype.createPanner;
    const createBiquadFilter = AudioContext.prototype.createBiquadFilter;
    AudioContext.prototype.createPanner = function () {
      const node = createPanner.call(this), point = [];
      for (const [index, axis] of ['X', 'Y', 'Z'].entries()) {
        const param = node['position' + axis], setValueAtTime = param.setValueAtTime;
        param.setValueAtTime = function (value, time) {
          point[index] = value;
          return setValueAtTime.call(this, value, time);
        };
      }
      panners.push({node, point});
      return node;
    };
    AudioContext.prototype.createBiquadFilter = function () {
      const node = createBiquadFilter.call(this); filters.push(node); return node;
    };
    document.querySelector('button').onclick = () => {
      window.nisAudio.setSchoolAudio(true);
      window.nisAudio.unlockSchoolAudio();
    };
    window.sampleSparkAudio = () => {
      for (const blocked of [false, true]) {
        window.nisAudio.playSpark({point: {x: 4, y: 1.3, z: -3}, blocked});
      }
      window.nisAudio.playSpark(null);
      window.nisAudio.setSchoolAudio(false);
      window.nisAudio.playSpark({point: {x: 4, y: 1.3, z: -3}, blocked: true});
      return {
        panners: panners.map(({node, point}) => ({point, range:node.maxDistance, model:node.distanceModel})),
        filters: filters.map(f => [f.type, f.frequency.value]),
      };
    };
  });
  await page.getByRole('button', {name: 'Enable audio'}).click();
  await expect.poll(() => page.evaluate(() => window.nisAudio.schoolAudioRunning())).toBe(true);
  const direct = {point:[4, 1.3, -3], range:20, model:'linear'};
  expect(await page.evaluate(() => window.sampleSparkAudio())).toEqual({
    panners:[direct, direct], filters:[['lowpass', 22000], ['highpass', 1800], ['highpass', 1800], ['lowpass', 780]],
  });
});

test('floor timbres differ, and furniture occlusion follows the wall instead of resistance', async ({page}) => {
  const bundle = await build({stdin:{resolveDir:process.cwd(),contents:`
    export * from './school-audio.js';
    export {worldSoundSource} from './audio-spatial.js';
    export {Mesh, MeshBasicMaterial, BoxGeometry, Raycaster, Vector3} from 'three';
  `}, format:'iife',globalName:'nisAudio',bundle:true,write:false});
  await page.setContent('<button>Enable audio</button>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.evaluate(()=>{
    const filters=[];
    const original=AudioContext.prototype.createBiquadFilter;
    AudioContext.prototype.createBiquadFilter=function () {
      const filter=original.call(this); filters.push(filter); return filter;
    };
    document.querySelector('button').onclick=()=>{
      window.nisAudio.setSchoolAudio(true);
      window.nisAudio.unlockSchoolAudio();
    };
    window.samplePolishAudio=()=>{
      const a=window.nisAudio, frequency=()=>filters.map(node=>node.frequency.value);
      const before=filters.length;
      for(const material of ['granite','hall_maple','V15 • спортивное покрытие','77 · Антрацитовый ворс'])
        a.playStep(.69,0,a.groundStepSurface(material));
      const footsteps=frequency().slice(before);
      const wall=new a.Mesh(new a.BoxGeometry(2,2,.1),new a.MeshBasicMaterial());
      const furnitureMesh=new a.Mesh(new a.BoxGeometry(2,2,1.6),new a.MeshBasicMaterial());
      furnitureMesh.position.set(0,1,-4); furnitureMesh.updateMatrixWorld(true);
      const surface=[0,1,-3.2];
      const listener=new a.Vector3(0,1,0), ray=new a.Vector3(), cast=new a.Raycaster();
      let sounds=0;
      const sourceAt=point=>{
        sounds++;
        return a.worldSoundSource(listener,new a.Vector3().fromArray(point),ray,(from,dir,far)=>{
          cast.set(from,dir); cast.far=far; return cast.intersectObjects([wall,furnitureMesh])[0];
        });
      };
      const furniture={world:[0,1,-4],speed:0,effort:1,mass:40,surface:'hard',impact:.8};
      const sample=(id,x,blocked)=>{
        wall.position.set(x,1,-2); wall.updateMatrixWorld(true);
        const start=filters.length;
        a.playFurnitureMotion(id,1000,{...furniture,blocked},sourceAt,surface);
        return frequency().slice(start);
      };
      const resistance=sample('resistance',3,true);
      const wallOnly=sample('wall',0,false);
      const beforeQuiet=filters.length;
      a.playFurnitureMotion('quiet',1000,{...furniture,impact:0},sourceAt,surface);
      return {footsteps,resistance,wallOnly,sounds,quiet:filters.length-beforeQuiet};
    };
  });
  await page.getByRole('button',{name:'Enable audio'}).click();
  await expect.poll(()=>page.evaluate(()=>window.nisAudio.schoolAudioRunning())).toBe(true);
  expect(await page.evaluate(()=>window.samplePolishAudio())).toEqual({
    footsteps:[3100,1350,1950,580],resistance:[1763],wallOnly:[1763,780],sounds:2,quiet:0
  });
});

test('local pupil shoe keeps the dry attack and gains a bounded room-dependent WebAudio tail', async ({page}) => {
  const bundle = await build({
    entryPoints:['school-audio.js'], format:'iife', globalName:'nisAudio',
    bundle:true, write:false
  });
  const results = [];
  for (const {reflection,enclosed} of [
    {reflection:false,enclosed:true},
    {reflection:true,enclosed:false},
    {reflection:true,enclosed:true},
  ]) {
    await page.goto('about:blank');
    await page.evaluate(() => {
      // Real Chromium OfflineAudioContext; make the ordinary lazy unlock
      // graph available before its one render, with classroom hush silenced
      // so only the same deterministic shoe event is measured each time.
      window.AudioContext = function () {
        const context = new OfflineAudioContext(2, 39690, 44100);
        Object.defineProperty(context,'state',{value:'running'});
        let fft=0, played=0, panners=0, delays=0;
        for (const [method,count] of [
          ['createConvolver',()=>fft++],
          ['createDelay',()=>delays++],
          ['createBufferSource',()=>played++],
          ['createPanner',()=>panners++]
        ]) {
          const old = context[method].bind(context);
          context[method] = (...args) => { count(); return old(...args); };
        }
        const makeOscillator = context.createOscillator.bind(context);
        context.createOscillator = () => {
          const osc = makeOscillator();
          osc.start = () => {};
          return osc;
        };
        window.measure = () => ({fft,played,panners,delays});
        window.offline = context;
        Math.random = () => .5;
        return context;
      };
    });
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    results.push(await page.evaluate(async ({reflection,enclosed}) => {
      nisAudio.setSchoolAudio(true);
      // Keep the remote reverb classifier fixed; only local shoes change.
      nisAudio.setSchoolAcoustics(false);
      nisAudio.setLocalGroundRoom(enclosed);
      nisAudio.unlockSchoolAudio();
      nisAudio.playStep(.69,0,'hard',undefined,reflection);
      const {fft,played,panners,delays} = window.measure();
      const buffer = await window.offline.startRendering();
      const samples = buffer.getChannelData(0);
      const rms = (a,b) => Math.sqrt(samples.slice(a,b).reduce((s,x)=>s+x*x,0)/(b-a));
      return {fft,played,panners,delays,attack:rms(0,441),window:Array.from(samples.slice(0,5100))};
    }, {reflection,enclosed}));
  }
  const [dry, hall, room] = results;
  expect(dry).toMatchObject({fft:0, played:1, panners:0, delays:0});
  for (const wet of [room,hall]) {
    expect(wet).toMatchObject({fft:0, played:1, panners:0, delays:2});
    expect(wet.attack).toBeCloseTo(dry.attack,6);
  }
  function wetRms(reflection,start,end) {
    const d = reflection.window.slice(start,end).map((x,i)=>x-dry.window[start+i]);
    return Math.sqrt(d.reduce((sum,x)=>sum+x*x,0)/d.length);
  }
  const after = {earlyHall:wetRms(hall,1102,1940),earlyRoom:wetRms(room,1102,1940),lateHall:wetRms(hall,3850,5100),lateRoom:wetRms(room,3850,5100)};
  expect(after.earlyHall).toBe(0);
  expect(after.earlyRoom).toBeGreaterThan(.0005);
  expect(after.lateHall).toBeGreaterThan(after.lateRoom*2);
  expect(after.lateHall).toBeLessThan(dry.attack*.20);
  console.log(JSON.stringify({attack:dry.attack,...after}));
});
