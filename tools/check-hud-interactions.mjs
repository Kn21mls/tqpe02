// Isolated browser regression test. Uses real components and fixture snapshots;
// not a substitute for a LAN match on the rendered school.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

const bundle = await build({
  stdin: {resolveDir:process.cwd(), contents:`
    import {createOperatorsHud} from './operators-hud.js';
    import {createHud} from './hud.js';
    import {setBinding} from './key-bindings.js';
    window.startMatch = function() {
      setBinding('use','KeyU');
      setBinding('items','KeyZ');
      document.getElementById('school-room').hidden = true;
      window.match = createHud(document.getElementById('tour'), {language:'en'});
      match.setMode({mode:'hunt',role:'spectator'});
      window.watch = cooldown => match.setSpectating('Camera 02',{cooldown,
        next:()=>commands.push(['next']),mark:()=>commands.push(['mark']),
        nextLabel:'Camera',markLabel:'Reveal',unit:'s'});
      watch(3);
    };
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
  for (const css of ['style','hud','menu','interaction']) await page.addStyleTag({content:await readFile('dist/'+css+'.css','utf8')});
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.evaluate(() => startStrip());
  const record = page.locator('#operators-record-button');
  assert.equal(await record.getAttribute('aria-label'), 'Stop (T)');
  assert.equal(await record.getAttribute('data-key'), 'T');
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
  // Issuing Stop does not itself create a clip or imply a successful transfer.
  const receipt = page.locator('.operators-receipt');
  assert.ok(await receipt.isHidden());
  await page.evaluate(() => refresh({recording:null,takeCount:1}));
  assert.match(await receipt.textContent(), /Saved take 01/);
  await page.evaluate(() => {
    document.getElementById('operators-hud').open = false;
    window.offer = now => refresh({holder:'b', recording:null, takeCount:1, now,
      passing:true,handoff:{from:'b',to:'a',expires:4500}});
    offer(1500);
  });
  const accept = page.locator('#operators-accept-button');
  assert.ok(await accept.isVisible());
  await accept.focus();
  assert.match(await page.locator('#operators-hud summary small').textContent(), /3 s/);
  await page.evaluate(() => offer(3500));
  assert.match(await page.locator('#operators-hud summary small').textContent(), /1 s/);
  assert.ok(await accept.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => commands.at(-1)[0]), 'accept');
  assert.ok(await receipt.isHidden());
  await page.evaluate(() => refresh({recording:null,takeCount:1,now:3550}));
  assert.match(await receipt.textContent(), /You have the camera/);
  await page.evaluate(() => refresh({recording:null,takeCount:1,now:7500}));
  assert.ok(await receipt.isHidden());
  await page.evaluate(() => refresh({takeCount:1,now:7600}));
  await page.evaluate(() => refresh({takeCount:1,recording:null,now:7800},'ru'));
  assert.match(await receipt.textContent(), /не сохранён/);
  await record.focus();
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
  await page.evaluate(() => startMatch());
  const cameras = page.locator('.hud-camera');
  assert.equal(await cameras.first().textContent(), 'U · Camera');
  assert.ok(await cameras.last().isDisabled());
  await cameras.first().click();
  await page.evaluate(() => watch(0));
  assert.equal(await cameras.last().textContent(), 'Z · Reveal');
  await cameras.last().click();
  assert.deepEqual(await page.evaluate(() => commands.slice(-2)), [['next'],['mark']]);
  await page.evaluate(() => {
    match.setSpectating('Guest');
    match.setTasks([{done:true,label:'1'}, {done:false,label:'2'}, {done:false,label:'3'}], 2);
    match.showRole('monitor');
  });
  assert.ok(await cameras.first().isHidden());
  assert.match(await page.locator('.hud-badge-body p').textContent(), /Z to dash.*hold U/);
  assert.equal(await page.locator('.hud-quota').getAttribute('max'), '2');
  await page.evaluate(() => match.showResults({title:'The required panels are repaired — the lights are on',
    rows:[{name:'Panels', score:'2/2'}], rematch:{owner:false,canRematch:false,reason:'Host starts the next round'}}));
  assert.ok(await page.locator('.hud-results-actions .btn').isHidden());
  assert.ok(await page.locator('.hud-results-actions .ghost').evaluate(el => el === document.activeElement),
    'A guest starts on the only action they can take');
  assert.equal(await page.locator('.hud-results-note').textContent(), 'Host starts the next round');
  await page.locator('.hud-results-actions .ghost').focus();
  await page.evaluate(() => match.showResults({title:'Lights on', rematch:{owner:true,canRematch:true}}));
  assert.ok(await page.locator('.hud-results-actions .ghost').evaluate(el => el === document.activeElement));
  assert.ok(await page.locator('.hud-results-actions .btn').isEnabled());
  await page.evaluate(() => {
    match.showResults();
    match.showResults({title:'Lights on', rematch:{owner:true,canRematch:true}});
  });
  assert.ok(await page.locator('.hud-results-actions .btn').evaluate(el => el === document.activeElement),
    'The host can start a rematch from the keyboard');
  await page.evaluate(() => match.destroy());
  assert.deepEqual(errors, []);
  console.log('Hunt: role bindings, camera tools and cooldown, quota, host switch and rematch reason passed');
  console.log('Operators: key remap, framed/locked focus, pointer hold, take receipt, private offer expiry clock, review, shared take, 320px layout passed');
} finally {
  await browser.close();
}
