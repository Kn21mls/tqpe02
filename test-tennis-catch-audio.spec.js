import {expect, test} from '@playwright/test';
import {build} from 'esbuild';

test('real Web Audio mixes the verified tennis catch as short near-hand fabric, without a mute or miss tone', async ({page}) => {
  const bundle = await build({stdin: {resolveDir:process.cwd(), contents:`
    export {playTennisCatch, schoolAudioRunning, setSchoolAudio, setSchoolAudioMix, unlockSchoolAudio} from './school-audio.js';
    export {observeTennisCatch} from './tennis-catch-audio.js';
    export {createTennisVolley} from './tennis-volley.js';
    export {createWallTennis} from './wall-tennis.js';
  `}, format: 'iife', globalName: 'tennisAudio', bundle: true, write: false});
  await page.goto('about:blank');
  await page.setContent('<button>Enable audio</button>');
  await page.addScriptTag({content: bundle.outputFiles[0].text});
  await page.evaluate(() => {
    const audio = window.tennisAudio, clips = [];
    const native = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      clips.push(this.buffer);
      return native.apply(this,args);
    };
    const drill = audio.createTennisVolley({storage: () => null});
    const tennis = audio.createWallTennis(undefined, event => audio.observeTennisCatch(drill, event, audio.playTennisCatch));
    drill.start();
    const land = (clean = true) => {
      tennis.launch();
      tennis.impact('wall');
      if (!clean) tennis.noteFloor();
      tennis.retrieve();
    };
    window.captureTennis = {
      land,
      clips,
      miss() { tennis.launch(); tennis.tick(9); tennis.retrieve(); },
    };
    document.querySelector('button').onclick = () => {
      audio.setSchoolAudio(true);
      audio.unlockSchoolAudio();
    };
    land(); // A correctly scored catch before opt-in still emits no sound.
  });
  expect(await page.evaluate(() => window.captureTennis.clips.length)).toBe(0);
  await page.getByRole('button', {name:'Enable audio'}).click();
  await expect.poll(() => page.evaluate(() => window.tennisAudio.schoolAudioRunning())).toBe(true);
  const sample = await page.evaluate(async () => {
    const capture = window.captureTennis, audio = window.tennisAudio;
    capture.land(false);
    capture.miss();
    const before = capture.clips.length;
    capture.land();
    capture.land();
    const after = capture.clips.length;
    audio.setSchoolAudioMix({effects:0});
    capture.land();
    const muted = capture.clips.length;
    const [a, b] = capture.clips;
    const rate = a.sampleRate;
    const offline = new OfflineAudioContext(2, Math.ceil(.15 * rate), rate);
    const source = offline.createBufferSource(), cutoff = offline.createBiquadFilter(), gain = offline.createGain(), pan = offline.createStereoPanner();
    source.buffer = a;
    cutoff.frequency.value = 1900;
    gain.gain.value = .26;
    pan.pan.value = .13;
    source.connect(cutoff).connect(gain).connect(pan).connect(offline.destination);
    source.start();
    const output = await offline.startRendering();
    const left = output.getChannelData(0), right = output.getChannelData(1);
    const rms = values => Math.sqrt(values.reduce((sum,value) => sum + value ** 2,0)/values.length);
    return {before, after, muted, same:a === b, length:a.duration,
      peak:Math.max(...right.map(Math.abs)), left:rms(left), right:rms(right),
      tail:rms(right.slice(Math.ceil(.134*rate)))};
  });
  expect(sample.before).toBe(0);
  expect(sample.after).toBe(2);
  expect(sample.muted).toBe(2);
  expect(sample.same).toBe(false);
  expect(sample.length).toBeCloseTo(.118, 3);
  expect(sample.peak).toBeGreaterThan(.02);
  expect(sample.peak).toBeLessThan(.055);
  expect(sample.right).toBeGreaterThan(sample.left);
  expect(sample.tail).toBeLessThan(.0001);
});
