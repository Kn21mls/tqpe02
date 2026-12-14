import {test, expect} from '@playwright/test';
import {build} from 'esbuild';

test('spatial audio loses energy over distance and through a wall in real WebAudio', async ({page}) => {
  const bundle = await build({entryPoints: ['audio-spatial.js'], format: 'iife', globalName: 'nisSpatial', bundle: true, write: false});
  await page.goto('about:blank');
  await page.addScriptTag({content: bundle.outputFiles[0].text});
  const result = await page.evaluate(async () => {
    async function render(distance, blocked, enclosed = null) {
      const rate = 48000;
      const c = new OfflineAudioContext(2, rate, rate);
      const source = c.createBufferSource(), bus = c.createGain();
      const reverb = window.nisSpatial.createSchoolReverb(c, bus, Boolean(enclosed));
      bus.connect(c.destination);
      if (enclosed === null) reverb.input.disconnect();
      const signal = c.createBuffer(1, rate / 20, rate);
      const waveform = signal.getChannelData(0);
      for (let i = 0; i < waveform.length; i++) {
        waveform[i] = (Math.sin(2 * Math.PI * 220 * i / rate) + Math.sin(2 * Math.PI * 4000 * i / rate)) * .35;
      }
      source.buffer = signal;
      window.nisSpatial.setListenerPose(c, {x: 0, y: 0, z: 0}, {x: 0, y: 0, z: -1});
      window.nisSpatial.connectSpatialVoice(c, source, bus, reverb.input,
        {x: 0, y: 0, z: -distance}, blocked, [source]);
      source.start();
      const data = (await c.startRendering()).getChannelData(0);
      let early = 0, late = 0;
      for (let i = 0; i < data.length; i++) {
        if (i < rate / 10) early += data[i] ** 2;
        else late += data[i] ** 2;
      }
      return {early, late};
    }
    const [near, far, wall, openWet, roomWet] = await Promise.all([
      render(2, false), render(12, false), render(2, true),
      render(2, false, false), render(2, false, true),
    ]);
    return {near, far, wall, openWet, roomWet};
  });
  expect(result.near.early).toBeGreaterThan(result.wall.early * 1.6);
  expect(result.near.early).toBeGreaterThan(result.far.early * 4);
  expect(result.near.late).toBe(0);
  expect(result.openWet.late).toBeGreaterThan(0);
  expect(result.roomWet.late).toBeGreaterThan(result.openWet.late * 4);
});

test('shared school reverb shapes real early and late audio for several room zones', async ({page}) => {
  const bundle = await build({entryPoints: ['audio-spatial.js'], format: 'iife', globalName: 'nisSpatial', bundle: true, write: false});
  await page.goto('about:blank');
  await page.addScriptTag({content: bundle.outputFiles[0].text});
  const result = await page.evaluate(async () => {
    async function render(zone) {
      const rate = 48000;
      const c = new OfflineAudioContext(2, rate, rate);
      const reverb = window.nisSpatial.createSchoolReverb(c, c.destination, zone);
      const signal = c.createBuffer(1, 256, rate);
      signal.getChannelData(0)[0] = .5;
      const voice = c.createBufferSource();
      voice.buffer = signal;
      voice.connect(reverb.input);
      voice.start();
      const data = (await c.startRendering()).getChannelData(0);
      let energy = 0, late = 0, change = 0;
      for (let i = 0; i < data.length; ++i) {
        energy += data[i] ** 2;
        if (i >= .14 * rate) late += data[i] ** 2;
        if (i) change += (data[i] - data[i - 1]) ** 2;
      }
      return {onset: data.findIndex(value => Math.abs(value) > .000001) / rate,
        energy, late, color: change / energy};
    }
    return Object.fromEntries(await Promise.all(
      ['open', 'room', 'corridor', 'stairs', 'atrium', 'gym'].map(async zone => [zone, await render(zone)])));
  });
  expect(result.room.onset).toBeLessThan(result.corridor.onset - .015);
  expect(result.corridor.onset).toBeLessThan(result.stairs.onset - .009);
  expect(result.stairs.onset).toBeLessThan(result.atrium.onset - .009);
  expect(result.atrium.onset).toBeLessThan(result.gym.onset - .013);
  expect(result.gym.late).toBeGreaterThan(result.room.late * 2);
  expect(result.room.color).toBeLessThan(result.corridor.color * .65);
  expect(result.open.energy).toBeLessThan(result.room.energy);
});
