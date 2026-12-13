// Isolated browser regression test. Uses real components and fixture snapshots;
// not a substitute for a LAN match on the rendered school.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

const bundle = await build({
  stdin: {resolveDir:process.cwd(), contents:`
    import {createOperatorsHud} from './operators-hud.js';
    import {setBinding} from './key-bindings.js';
    window.startStrip = function() {
      setBinding('seek-decoy', 'KeyT');
      setBinding('fly', 'KeyP');
      window.commands = [];
      const hud = createOperatorsHud(document.getElementById('school-room'),
        (command, data) => commands.push([command, data]));
      const live = {holder:'a', phase:'filming', device:'raised', takeCount:0, now:1000, deadline:90000,
        recording:{owner:'a', elapsed:1000}, target:{amount:160}};
      window.refresh = (patch, language='en') => hud.update({mode:'operators',
        players:[{id:'a',name:'Host'}, {id:'b',name:'Guest'}], owner:'a',
        game:{round:1,operators:{...live,...patch}}}, 'a', language);
      refresh({});
    };
  `},
  write:false, bundle:true, platform:'browser',
});
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || undefined});
try {
  const page = await browser.newPage({viewport:{width:1024,height:580}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setContent('<section id="tour" class="live-view"><button hidden id="resume"></button><div id="school-room"></div></section>');
  for (const css of ['style','hud','menu']) await page.addStyleTag({content:await readFile('dist/'+css+'.css','utf8')});
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.evaluate(() => startStrip());
  const record = page.locator('#operators-record-button');
  assert.equal(await record.textContent(), 'Stop (T)');
  assert.equal(await page.locator('#operators-review-button').textContent(), 'Review');
  await record.focus();
  const original = await record.elementHandle();
  await page.evaluate(() => {refresh({framed:1}); refresh({framed:1,locked:true});});
  assert.ok(await original.evaluate(el => document.activeElement === el));
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => commands.map(([c]) => c)), ['stop']);
  await record.hover();
  await page.mouse.down();
  await page.evaluate(() => refresh({framed:2,locked:true}));
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => commands.map(([c]) => c)), ['stop','stop']);
  await page.evaluate(() => {
    window.review = reviewers => refresh({phase:'review', takeCount:1, recording:null,
      result:{bestClip:1,score:50,originalEvents:1,simulatedViews:110,teamRequesters:reviewers,targetReached:false},
      clips:[{id:1,score:50,views:110,duration:5500,kinds:['comedy','stunt'],reviewers}]}, 'ru');
    review(1);
  });
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'SUMMARY');
  const take = page.locator('#operators-clip-1');
  await take.focus();
  await page.evaluate(() => review(2));
  assert.ok(await take.evaluate(el => document.activeElement === el));
  assert.match(await take.getAttribute('title'), /2$/);
  await page.keyboard.press('Space');
  assert.deepEqual(await page.evaluate(() => commands.at(-1)), ['play',{clip:1}]);
  await page.setViewportSize({width:320,height:480});
  assert.ok(await take.evaluate(el => el.scrollWidth <= el.clientWidth));
  if (process.env.NIS_HUD_SHOT) await page.screenshot({path:process.env.NIS_HUD_SHOT});
  assert.deepEqual(errors, []);
  console.log('Operators: key remap, framed/locked focus, pointer hold, review, shared take, 320px layout passed');
} finally {
  await browser.close();
}
