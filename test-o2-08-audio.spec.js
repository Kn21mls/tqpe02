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
    for (let index = 0; index < 4; index++) window.nisAudio.playSpark();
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
