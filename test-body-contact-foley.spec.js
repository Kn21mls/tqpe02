import {readFile} from 'node:fs/promises';
import {test, expect} from '@playwright/test';
import {build} from 'esbuild';

test('the shipped body clips retain the thump peak and a short contact above 300 Hz', async ({page}) => {
  const bundle = await build({entryPoints:['school-foley.js'], format:'iife',
    globalName:'atlas', bundle:true, write:false});
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const mp3 = await readFile('dist/audio/foley.mp3', 'base64');
  const pairs = await page.evaluate(async encoded => {
    const rate = 44100;
    const ctx = new OfflineAudioContext(1, rate * 4, rate);
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const pick = atlas.splitFoley(ctx, await ctx.decodeAudioData(bytes.buffer), () => 0);
    const high = ctx.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 300;
    high.connect(ctx.destination);
    const peaks = ['thump', 'body', 'thump', 'body'].map((name, second) => {
      const voice = ctx.createBufferSource();
      voice.buffer = pick(name);
      voice.connect(high);
      voice.start(second);
      return voice.buffer.getChannelData(0).reduce((peak, x) => Math.max(peak, Math.abs(x)), 0);
    });
    const filtered = (await ctx.startRendering()).getChannelData(0);
    const energies = peaks.map((_, second) => filtered.subarray(second * rate, second * rate + rate / 10)
      .reduce((sum, x) => sum + x * x, 0));
    return [0, 2].map(i => ({
      peakChange: 20 * Math.log10(peaks[i + 1] / peaks[i]),
      contactChange: 10 * Math.log10(energies[i + 1] / energies[i]),
    }));
  }, mp3);
  for (const {peakChange, contactChange} of pairs) {
    expect(Math.abs(peakChange)).toBeLessThan(.5);
    expect(contactChange).toBeGreaterThan(1);
  }
});
