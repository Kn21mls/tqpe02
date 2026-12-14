import {test, expect} from '@playwright/test';
import {build} from 'esbuild';

test('review feedback starts only with accepted visible transport and keeps normal focus', async ({page}) => {
  const bundle = await build({
    stdin: {resolveDir: process.cwd(), contents: `
      export {createOperatorsHud} from './operators-hud.js';
      export {createOperatorsRound} from './operators-round.js';
    `}, bundle: true, format: 'iife', globalName: 'reviewFixture', write: false,
  });
  await page.goto('about:blank');
  await page.clock.install();
  await page.setContent('<main id="hud"></main><button id="resume" hidden>Resume</button>');
  await page.addScriptTag({content: bundle.outputFiles[0].text});
  await page.evaluate(() => {
    const {createOperatorsRound, createOperatorsHud} = window.reviewFixture;
    const commands = [], cues = [], frames = [];
    const engine = createOperatorsRound(['host','crew'], 0, {visible: () => true});
    const camera = [0,1.6,0,0,0], subject = [0,1.6,-3,0,0];
    engine.pose('host', camera, 10);
    engine.pose('crew', subject, 10);
    engine.command('host', 'record', 10);
    for (const stamp of [150,270,380,510,630,810,940,1060,1200]) {
      engine.pose('host', camera, stamp);
      engine.pose('crew', subject, stamp);
      engine.tick(stamp);
      if (stamp === 380) engine.signal('door', [0,1.6,-3], stamp);
      if (stamp === 810) engine.signal('stunt', [0,1.6,-3], stamp);
    }
    engine.command('host', 'stop', 1220);
    engine.finish(1260);
    const hud = createOperatorsHud(document.querySelector('#hud'), (type, details) => {
      commands.push([type, details?.clip]);
      return false; // input is not an optimistic accepted playback
    }, frame => { if (frame) frames.push(frame.at); }, kind => { cues.push(kind); });
    const update = () => hud.update({mode:'operators', owner:'host', players:[
      {id:'host', name:'Host'}, {id:'crew', name:'Guest'}],
      game:{round:1, operators:engine.snapshot('host')}}, 'host', 'en');
    update();
    window.probeReview = {
      accept() {
        if (!engine.command('host','play',1280,1)) throw new Error('Fixture could not enter accepted play');
        update();
        hud.clip({round:1, clip:engine.clip('host', 1)});
      },
      update,
      close: () => hud.update(null),
      commands, cues, frames,
    };
  });
  const button = page.locator('#operators-clip-1');
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(button).toBeFocused();
  await page.clock.runFor(100);
  expect(await page.evaluate(() => window.probeReview.commands[0])).toEqual(['play',1]);
  expect(await page.evaluate(() => window.probeReview.cues)).toEqual([]);
  await page.evaluate(() => window.probeReview.accept());
  await page.clock.runFor(850);
  expect(await page.evaluate(() => window.probeReview.cues)).toEqual([]);
  await expect(button).toBeFocused();
  await page.clock.runFor(160);
  expect(await page.evaluate(() => window.probeReview.cues)).toEqual(['review-start']);
  await expect(page.locator('#operators-hud summary')).toBeFocused();
  await page.evaluate(() => window.probeReview.update());
  await page.clock.runFor(1300);
  expect(await page.evaluate(() => window.probeReview.cues)).toEqual([
    'review-start','review-door','review-landing','review-end',
  ]);
  expect(await page.evaluate(() => window.probeReview.frames.at(-1))).toBe(1210);
  await page.evaluate(() => window.probeReview.close());
  await page.clock.runFor(600);
  expect(await page.evaluate(() => window.probeReview.cues)).toHaveLength(4);
});
