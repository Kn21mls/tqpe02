import {test, expect} from '@playwright/test';

const gameUrl = new URL('/?debug=1#play', process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080').href;

// G10/G11/G13 smoke: free play boots the physics sandbox with a bounded set of
// rigid bodies, locker covers near the spawn, and the sandbox inputs stay stable.
test('free play boots the physics sandbox, covers and plane record', async ({page}, testInfo) => {
  test.skip(testInfo.project.name.startsWith('mobile'), 'desktop keyboard smoke');
  test.setTimeout(240000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => localStorage.setItem('tapeSettings', JSON.stringify({quality: 'low', effects: false})));
  await page.goto(gameUrl);
  await page.waitForFunction(() => typeof document.querySelector('#start-solo')?.onclick === 'function');
  await page.click('#start-solo');
  await page.waitForSelector('#tour.live-view', {timeout: 120000});
  await page.waitForSelector('#viewport canvas', {timeout: 120000});
  await page.waitForFunction(() => window.__nisDebug?.()?.bodies > 0, null, {timeout: 120000});
  const stats = await page.evaluate(() => window.__nisDebug());
  expect(stats.bodies).toBeGreaterThan(0);
  expect(stats.furniture).toBeLessThanOrEqual(160);
  expect(stats.awake + stats.sleeping + stats.frozen).toBe(stats.bodies);
  expect(stats.cells).toBeGreaterThan(0);
  expect(stats.cover).toBeGreaterThan(0);

  await page.locator('#viewport canvas').click({position: {x: 40, y: 80}});
  await page.waitForFunction(() => Boolean(document.pointerLockElement));
  await page.keyboard.down('KeyQ');
  await expect(page.locator('#item-wheel')).toBeVisible();
  await expect(page.locator('.item-wheel-option')).toHaveCount(8);
  await page.keyboard.press('ArrowRight');
  await testInfo.attach('item-wheel-desktop', {body: await page.screenshot(), contentType: 'image/png'});
  await page.keyboard.up('KeyQ');
  await expect(page.locator('#held-prop')).toHaveText('Бумажный самолётик');
  await page.mouse.down();
  await expect(page.locator('#throw-meter')).toBeVisible();
  await page.waitForFunction(() => document.querySelector('#throw-meter').value > .24);
  await page.mouse.up();
  await expect(page.locator('#throw-meter')).toBeHidden();
  await expect.poll(async () => {
    const rows = await page.locator('#solo-status b').allTextContents();
    return rows.length >= 3 ? Number.parseFloat(rows[1].replace(',', '.')) : 0;
  }, {timeout: 45000}).toBeGreaterThan(.2);

  // Positioning instrumentation is restricted to the local development server.
  if (!process.env.NIS_TEST_ORIGIN) {
    await page.evaluate(() => {
      const spot = window.nisCovers()[0];
      const {camera} = window.nisScene();
      camera.position.copy(spot.entry);
      camera.lookAt(spot.threshold);
      camera.updateMatrixWorld(true);
    });
    await expect(page.locator('#interact-text')).toContainText('Спрятаться');
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => window.__nisDebug().hidden);
    expect(await page.evaluate(() => window.nisScene().camera.position.distanceTo(window.nisCovers()[0].inside))).toBeLessThan(.001);
    await testInfo.attach('locker-interior', {body: await page.screenshot(), contentType: 'image/png'});
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => !window.__nisDebug().hidden && window.nisScene().camera.near === .1);
  }
  const after = await page.evaluate(() => window.__nisDebug());
  expect(after.furniture).toBeLessThanOrEqual(160);
  expect(errors).toEqual([]);
});

test('touch free play uses the item wheel and a single contextual throw button', async ({page}, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('mobile'), 'touch layout only');
  test.setTimeout(240000);
  await page.addInitScript(() => localStorage.setItem('tapeSettings', JSON.stringify({quality: 'low', effects: false})));
  await page.goto(gameUrl);
  await page.waitForFunction(() => typeof document.querySelector('#start-solo')?.onclick === 'function');
  await page.tap('#start-solo');
  await page.waitForSelector('#tour.live-view', {timeout: 120000});
  await page.waitForFunction(() => window.__nisDebug?.()?.bodies > 0, null, {timeout: 120000});
  await expect(page.locator('#item-use')).toBeHidden();
  await page.tap('#item-select');
  await expect(page.locator('#item-wheel')).toBeVisible();
  await testInfo.attach('item-wheel-mobile', {body: await page.screenshot(), contentType: 'image/png'});
  await page.getByRole('button', {name:'Теннисный мяч'}).tap();
  await expect(page.locator('#item-wheel')).toBeHidden();
  await expect(page.locator('#held-prop')).toHaveText('Теннисный мяч');
  const button = page.locator('#item-use');
  await expect(button).toBeVisible();
  const box = await button.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(page.locator('#throw-meter')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('#throw-meter')).toBeHidden();
  await expect(page.locator('#pad')).toBeVisible();
});
