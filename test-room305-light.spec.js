import {test, expect} from '@playwright/test';

// Opt-in: NIS_TEST_ROOM305=1 npx playwright test test-room305-light.spec.js --project=chromium
const url = new URL('/room-305/?debug=1#solo', process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080');
const local = ['localhost', '127.0.0.1'].includes(url.hostname);
test.skip(!local || process.env.NIS_TEST_ROOM305 !== '1', 'requires the local Room 305 build and review hooks');

test('305: first movement key captures the mouse; looking needs no click or hold', async ({page, isMobile, browserName}) => {
  test.skip(isMobile || browserName !== 'chromium', 'desktop Chromium pointer lock regression');
  test.setTimeout(120000);
  await page.addInitScript(() => localStorage.setItem('tapeSettings', JSON.stringify({quality:'potato', effects:false})));
  await page.setViewportSize({width:760, height:425});
  const streamingUrl = new URL(url);
  streamingUrl.searchParams.set('mapStream', '1');
  await page.goto(streamingUrl.href, {waitUntil:'domcontentloaded'});
  await page.waitForSelector('#tour.live-view', {timeout:110000});
  expect(await page.evaluate(() => document.pointerLockElement)).toBe(null);
  await page.mouse.move(200, 200);
  await page.keyboard.press('KeyW');
  await expect.poll(() => page.evaluate(() => document.pointerLockElement === document.querySelector('#viewport canvas'))).toBe(true);
  const yaw = await page.evaluate(() => window.nisScene().camera.rotation.y);
  // Headless CDP sends screen coordinates, not raw OS deltas once locked.
  // The lock above is real; inject the unlocked-button input event separately.
  await page.evaluate(() => document.dispatchEvent(new MouseEvent('mousemove',
    {movementX: 24, movementY: 0, buttons: 0})));
  await expect.poll(() => page.evaluate(() => window.nisScene().camera.rotation.y)).not.toBeCloseTo(yaw, 3);
});

test('305: a browser that blocks Pointer Lock still supports looking without dragging', async ({page, isMobile}) => {
  test.skip(isMobile, 'desktop mouse fallback');
  test.setTimeout(120000);
  await page.addInitScript(() => {
    localStorage.setItem('tapeSettings', JSON.stringify({quality:'potato', effects:false}));
    HTMLElement.prototype.requestPointerLock = function () { throw new DOMException('Embedded browser', 'SecurityError'); };
  });
  await page.setViewportSize({width:760, height:425});
  const streamingUrl = new URL(url);
  streamingUrl.searchParams.set('mapStream', '1');
  await page.goto(streamingUrl.href, {waitUntil:'domcontentloaded'});
  await page.waitForSelector('#tour.live-view', {timeout:110000});
  await page.locator('#mouse-capture').click();
  await expect(page.locator('#mouse-standalone')).toHaveAttribute('href', streamingUrl.href);
  await expect(page.locator('#mouse-standalone')).toBeVisible();
  const yaw = await page.evaluate(() => window.nisScene().camera.rotation.y);
  await page.mouse.move(290, 200, {steps:12});
  await page.mouse.move(330, 200, {steps:5});
  await expect.poll(() => page.evaluate(() => window.nisScene().camera.rotation.y)).not.toBeCloseTo(yaw, 3);
  expect(await page.evaluate(() => document.pointerLockElement)).toBe(null);
});

test('305: both rockers control the same lights, including touch and key repeat', async ({page, isMobile}) => {
  test.setTimeout(180000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', m => {
    if (m.type() === 'error' && /shader|webgl/i.test(m.text())) errors.push(m.text());
  });
  await page.setViewportSize({width:760, height:425});
  await page.addInitScript(() => localStorage.setItem('tapeSettings', JSON.stringify({quality:'potato', effects:false})));
  await page.goto(url.href, {waitUntil:'domcontentloaded'});
  await page.waitForSelector('#tour.live-view', {timeout:120000});
  if (!isMobile) await page.locator('#viewport canvas').click({position:{x:42, y:88}});

  // Only set the initial pose. The regular input path must perform both actions.
  const aim = target => page.evaluate(to => window.nisFurnitureAim([37.62515,9.27,41.37282], to), target);
  const prompt = page.locator('#interact-text');
  const button = page.locator('#use-door');
  const checkPower = on => expect.poll(() => page.evaluate(() => {
    const fixtures = [];
    window.nisScene().scene.traverse(mesh => {
      if (mesh.material?.name === 'nis305_fixture_unlit') fixtures.push(mesh.material.emissiveIntensity > 0);
    });
    return fixtures;
  }), {timeout:15000}).toEqual([on, on]); // ceiling array and board strip

  await checkPower(false);
  await aim([36.77309,9.396,42.13296]);
  await expect(prompt).toHaveText(/Включить свет|Turn on the light/, {timeout:15000});
  if (isMobile) {
    await expect(button).toHaveText(/Свет|Light/);
    await button.tap();
  } else {
    await page.keyboard.down('e');
    await page.keyboard.down('e'); // auto-repeat must not immediately undo the toggle
    await page.keyboard.up('e');
  }
  await expect(prompt).toHaveText(/Выключить свет|Turn off the light/, {timeout:15000});
  await checkPower(true);
  await aim([36.865,9.396,42.225]);
  if (isMobile) await button.tap();
  else await page.keyboard.press('e');
  await checkPower(false);
  expect(errors).toEqual([]);
});
