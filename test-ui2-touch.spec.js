import {test, expect} from '@playwright/test';

const entry = new URL('/#play', process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080');
const menuReady = page => page.locator('#game-lobby[data-ready]').waitFor({state: 'attached'});

// Preserve the touch device profile and viewport while keeping software
// framebuffer load reproducible across CI runners.
test.use({deviceScaleFactor: 1});

test('interface settings are localized, accessible at mobile widths and retain old preferences', async ({page}, info) => {
  test.skip(!['mobile-safari', 'mobile-chrome'].includes(info.project.name));
  test.setTimeout(70000);
  await page.addInitScript(() => {
    if (!localStorage.tapeSettings) localStorage.tapeSettings = JSON.stringify({quality: 'potato', touchSensitivity: 175});
    localStorage.setItem('nisLanguage', 'en');
  });
  await page.goto(entry.href);
  await menuReady(page);
  await page.locator('#menu-settings').tap();
  const panel = page.locator('#panel');
  await expect(panel).toBeVisible();
  const prefs = panel.locator('#game-hud-settings');
  await expect(prefs.locator('legend')).toHaveText('In-game interface');
  await expect(prefs.locator('#touch-look')).toHaveValue('swipe');
  for (const [width, height] of [[768,1024],[1024,768],[568,320],[667,375],[844,390]]) {
    await page.setViewportSize({width, height});
    await expect(prefs.locator('select').first()).toBeVisible();
    const size = await panel.evaluate(node => ({scroll: node.scrollWidth, client: node.clientWidth}));
    const controls = await prefs.locator('label').evaluateAll(items => items.map(item => item.getBoundingClientRect().height));
    expect(size.scroll, width + '×' + height).toBeLessThanOrEqual(size.client + 1);
    expect(Math.min(...controls), 'touch row height at ' + width).toBeGreaterThanOrEqual(44);
  }
  await prefs.locator('#hud-mode').selectOption('minimal');
  await prefs.locator('#hud-size').selectOption('large');
  await prefs.locator('#hud-opacity').selectOption('light');
  await prefs.locator('#touch-look').selectOption('stick');
  await prefs.locator('#hud-reduced-motion').check();
  await expect(page.locator('#tour')).toHaveAttribute('data-game-hud', 'minimal');
  await expect(page.locator('html')).toHaveClass(/game-reduced-motion/);
  await page.reload();
  await menuReady(page);
  await page.locator('#menu-settings').tap();
  await expect(prefs.locator('#hud-mode')).toHaveValue('minimal');
  await expect(prefs.locator('#hud-size')).toHaveValue('large');
  await expect(prefs.locator('#hud-opacity')).toHaveValue('light');
  await expect(prefs.locator('#touch-look')).toHaveValue('stick');
  await expect(prefs.locator('#hud-reduced-motion')).toBeChecked();
  await expect(panel.locator('#touch-sensitivity')).toHaveValue('175');
  await expect(panel.locator('#quality')).toHaveValue('potato');
});

test('mobile uses three independent fingers for actual movement, view and throw, then safely cancels', async ({page}, info) => {
  test.skip(info.project.name !== 'mobile-chrome' || !['localhost','127.0.0.1'].includes(entry.hostname));
  test.setTimeout(190000);
  await page.setViewportSize({width: 844, height: 390});
  const issues = [];
  page.on('pageerror', error => issues.push(error.message));
  await page.addInitScript(() => localStorage.setItem('tapeSettings', JSON.stringify({quality:'potato',effects:false})));
  await page.goto(entry.href);
  await menuReady(page);
  await page.locator('#start-solo').tap();
  await page.waitForSelector('#tour.live-view', {timeout: 120000});
  const move = page.locator('#joystick');
  const use = page.locator('#item-use');
  await expect(page.locator('#look-stick')).toBeHidden();
  await expect(page.locator('#touch-emote')).toBeHidden();
  await page.locator('#item-select').tap();
  await page.getByRole('button', {name: 'Бумажный самолётик'}).tap();
  await expect(use).toBeVisible();
  const [m,a] = await Promise.all([move.boundingBox(),use.boundingBox()]);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', {enabled: true, maxTouchPoints: 5});
  const t = (type,touchPoints=[]) => cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  const p = {id:1,x:m.x+m.width*.5,y:m.y+m.height*.18};
  const swipe = {id:2,x:430,y:190};
  const action = {id:3,x:a.x+a.width*.5,y:a.y+a.height*.5};
  const camera = () => page.evaluate(() => {
    const {camera} = window.nisScene();
    return {xyz: camera.position.toArray(), direction: camera.quaternion.toArray()};
  });
  const delta = (a,b) => Math.hypot(...a.map((v,i)=>v-b[i]));
  const baseline = await camera();
  try {
    await t('touchStart',[p]);
    await t('touchStart',[p, swipe]);
    await t('touchStart',[p, swipe, action]);
    await expect(page.locator('#throw-meter')).toBeVisible();
    await t('touchMove',[p,{...swipe,x:492,y:157},action]);
    await expect.poll(async () => delta((await camera()).direction,baseline.direction), {timeout:15000}).toBeGreaterThan(.03);
    await expect.poll(async () => delta((await camera()).xyz,baseline.xyz), {timeout:15000}).toBeGreaterThan(.10);
    await expect(page.locator('#throw-meter')).toBeVisible();
    await info.attach('touch-three-finger-play', {body: await page.screenshot(), contentType:'image/png'});
  } finally {
    await t('touchCancel');
  }
  await expect(page.locator('#throw-meter')).toBeHidden();
  expect(await move.locator('span').evaluate(node=>node.style.transform)).toBe('');
  // Turning the phone upright pauses the game and lets go of the stick.
  await t('touchStart',[p]);
  try {
    await expect.poll(() => move.locator('span').evaluate(node=>node.style.transform)).not.toBe('');
    await page.setViewportSize({width: 390, height: 844});
    await expect(page.locator('#turn-phone')).toBeVisible();
    await expect.poll(() => move.locator('span').evaluate(node=>node.style.transform)).toBe('');
  } finally { await t('touchCancel'); }
  await page.setViewportSize({width: 667, height: 375});
  await page.locator('#resume').tap();
  await expect(move).toBeVisible();
  const jump = page.locator('#pad [data-key="Space"]');
  const [moveBox,useBox,jumpBox] = await Promise.all([move.boundingBox(),use.boundingBox(),jump.boundingBox()]);
  for (const rect of [moveBox,useBox,jumpBox]) {
    expect(rect.width).toBeGreaterThanOrEqual(44);
    expect(rect.height).toBeGreaterThanOrEqual(44);
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.y).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(667);
    expect(rect.y + rect.height).toBeLessThanOrEqual(375);
  }
  await expect(page.locator('#held-prop')).toBeVisible();
  expect(issues).toEqual([]);
});
