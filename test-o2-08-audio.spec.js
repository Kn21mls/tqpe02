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
    panners:[direct, direct],
    // Master cover LP and independent ballast filter, followed by the original spark, room and wall paths.
    filters:[['lowpass', 22000], ['lowpass', 820], ['highpass', 1800], ['lowpass', 4200], ['highpass', 1800], ['lowpass', 780]],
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
    // The first step initializes one shared room-return damper.
    footsteps:[3100,4200,1350,1950,580],resistance:[1763],wallOnly:[1763,780],sounds:2,quiet:0
  });
});

test('a reversed door swing emits closing foley and a blocked or initial-snapshot door stays silent', async ({page}) => {
  const bundle = await build({stdin: {resolveDir: process.cwd(), contents: `
    export {DoorSwings} from './doors.js';
    export {Group} from 'three';
    export {playDoor, setSchoolAudio, unlockSchoolAudio, schoolAudioRunning} from './school-audio.js';
  `}, format: 'iife', globalName: 'nisDoorAudio', bundle: true, write: false});
  await page.setContent('<button>Enable audio</button>');
  await page.addScriptTag({content: bundle.outputFiles[0].text});
  await page.evaluate(() => {
    const audio = window.nisDoorAudio;
    const started = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      // Distinguish the actual opening/closing synthesized buffers by their RMS envelope.
      const data = this.buffer.getChannelData(0), rate = this.buffer.sampleRate;
      const rms = (lo, hi) => {
        let energy = 0;
        const first = Math.round(lo * rate), last = Math.round(hi * rate);
        for (let i = first; i < last; i++) energy += data[i] ** 2;
        return Math.sqrt(energy / (last - first));
      };
      started.push({early: rms(0, .02), middle: rms(.06, .085), late: rms(.125, .15)});
      return start.apply(this, args);
    };
    document.querySelector('button').onclick = () => {
      audio.setSchoolAudio(true);
      audio.unlockSchoolAudio();
    };
    window.moveAudibleDoor = () => {
      const hinge = new audio.Group(), swings = new audio.DoorSwings();
      const onMove = (_door, open) => audio.playDoor(open);
      swings.setOpen(hinge, true, true);
      swings.update(.035, false, null, onMove);
      const afterInitial = started.length;
      swings.setOpen(hinge, false, true);
      swings.toggle(hinge);
      swings.update(.035, false, () => true, onMove);
      const afterObstruction = started.length;
      swings.toggle(hinge);
      swings.update(.035, false, null, onMove);
      const reversalAngle = hinge.rotation.y;
      swings.toggle(hinge);
      swings.update(.035, false, null, onMove);
      swings.update(.55, false, null, onMove);
      return {started, afterInitial, afterObstruction, reversalAngle};
    };
  });
  await page.getByRole('button', {name: 'Enable audio'}).click();
  await expect.poll(() => page.evaluate(() => window.nisDoorAudio.schoolAudioRunning())).toBe(true);
  const {started, afterInitial, afterObstruction, reversalAngle} = await page.evaluate(() => window.moveAudibleDoor());
  expect(afterInitial).toBe(0);
  expect(afterObstruction).toBe(0);
  expect(reversalAngle).toBeGreaterThan(0);
  expect(reversalAngle).toBeLessThan(.2);
  expect(started).toHaveLength(2);
  expect(started[0].early).toBeGreaterThan(started[1].early * 2);
  expect(started[1].late).toBeGreaterThan(started[1].middle * 2);
});
