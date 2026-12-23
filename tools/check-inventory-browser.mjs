// Real input against the isolated picker. This checks the control, not physics
// or the WebGL school; use the LAN playtest to verify actual item outcomes.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {chromium, webkit} from '@playwright/test';

const touchWebkit = process.argv.includes('--webkit');
const browser = await (touchWebkit ? webkit : chromium).launch({
  executablePath:(touchWebkit ? process.env.WEBKIT_EXECUTABLE_PATH : process.env.CHROMIUM_EXECUTABLE_PATH) || undefined
});
try {
  const {outputFiles} = await build({bundle:true, write:false, stdin:{resolveDir:process.cwd(), contents:`
    import {createItemWheel} from './item-wheel.js';
    import {setBinding} from './key-bindings.js';
    setBinding('items','KeyZ');
    const dial = document.getElementById('item-wheel');
    window.picks = [];
    window.picker = createItemWheel(dial, id => picks.push(id));
    window.addEventListener('keydown', e => {
      if (e.code === 'KeyZ') picker.show('en', false, true);
      else if (picker.open && e.code !== 'Tab') {e.preventDefault(); picker.key(e.code);}
    });
    window.addEventListener('keyup', e => { if (e.code === 'KeyZ') picker.close(true); });
  `}});
  const page = await browser.newPage({hasTouch:true, viewport:{width:844,height:390}});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const html = await readFile('dist/index.html','utf8');
  const wheel = html.match(/<div id="item-wheel"[\s\S]*?<button class="item-wheel-close"[\s\S]*?<\/button>\s*<\/div>/);
  await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><section id="tour" class="live-view"><button id="previous">Items</button>' + wheel[0] + '</section>');
  for (const name of ['style','hud','menu','interaction']) {
    await page.addStyleTag({content:await readFile('dist/' + name + '.css', 'utf8')});
  }
  await page.addScriptTag({content:outputFiles[0].text});
  const open = () => page.evaluate(() => {document.getElementById('previous').focus(); picker.show('ru',true,true,'tennis');});
  await open();
  assert.equal(await page.locator('.item-wheel-option[aria-current=true]').getAttribute('aria-label'),'Теннисный мяч');
  await page.getByRole('button',{name:'Пустая бутылка'}).tap();
  assert.deepEqual(await page.evaluate(() => picks), ['bottle']);
  assert.equal(await page.evaluate(() => document.activeElement.id),'previous');
  await open();
  const ring = page.locator('.item-wheel-ring');
  await page.emulateMedia({reducedMotion:'reduce'});
  const rect = await ring.boundingBox();
  const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - .43 * rect.width, y);
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => picks), ['bottle','tennis']);
  await open();
  await page.mouse.move(x + .35 * rect.width,y);
  await page.mouse.down();
  await page.mouse.move(x,y);
  await page.mouse.up();
  assert.equal(await page.evaluate(() => picker.open),true);
  await page.keyboard.press('Escape');
  assert.deepEqual(await page.evaluate(() => picks), ['bottle','tennis']);
  await page.keyboard.down('KeyZ');
  assert.match(await page.locator('.item-wheel-help').textContent(), /Release Z/);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.up('KeyZ');
  assert.deepEqual(await page.evaluate(() => picks), ['bottle','tennis','plane']);
  for (const [width,height] of [[568,320],[667,375],[750,340],[844,390],[768,1024],[1024,768],[1280,720]]) {
    await page.setViewportSize({width,height});
    await open();
    await page.keyboard.press('Tab');
    assert.ok(await page.evaluate(() => document.activeElement.matches('.item-wheel-option')));
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('.item-wheel-option,.item-wheel-guide,.item-wheel-close,.item-wheel-hub')].every(el => {
      const b = el.getBoundingClientRect();
      return b.left >= -1 && b.right <= innerWidth + 1 && b.top >= -1 && b.bottom <= innerHeight + 1 && el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1;
    })), 'contents fit ' + width + 'x' + height);
    assert.equal(await ring.evaluate(el => el.getAnimations().length),0);
    if (process.env.NIS_DIAL_SHOTS) await page.screenshot({path:process.env.NIS_DIAL_SHOTS + '/dial-' + width + '.png'});
    await page.keyboard.press('Escape');
  }
  assert.deepEqual(errors, []);
  console.log((touchWebkit ? 'WebKit' : 'Chromium') + ': taps, radial drag, cancel, remapping, keyboard focus, reduced motion and seven viewports passed');
} finally {
  await browser.close();
}
