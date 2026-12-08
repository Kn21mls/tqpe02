import {test, expect} from '@playwright/test';

// G10/G11/G13 smoke: free play boots the physics sandbox with a bounded set of
// rigid bodies, locker covers near the spawn, and the sandbox inputs stay stable.
test('free play boots the physics sandbox, covers and plane record', async ({page}, testInfo) => {
  test.skip(testInfo.project.name.startsWith('mobile'), 'desktop keyboard smoke');
  test.setTimeout(240000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => localStorage.setItem('tapeSettings', JSON.stringify({quality: 'low', effects: false})));
  await page.goto('http://127.0.0.1:8080/?debug=1#play');
  await page.click('#mode-free');
  await page.click('#start-solo');
  await page.waitForSelector('#viewport canvas', {timeout: 120000});
  await page.waitForFunction(() => window.__nisDebug?.()?.bodies > 0, null, {timeout: 120000});
  const stats = await page.evaluate(() => window.__nisDebug());
  expect(stats.bodies).toBeGreaterThan(0);
  expect(stats.bodies).toBeLessThanOrEqual(24);
  expect(stats.cover).toBeGreaterThan(0);

  // The free-play plane records a distance and updates the HUD/rekord line.
  await page.keyboard.press('KeyG');
  await expect(page.locator('#solo-status')).toContainText(/\d+([.,]\d+)?\s*(м|m)/, {timeout: 45000});

  await page.keyboard.press('KeyE');
  await page.keyboard.press('KeyR');
  await page.keyboard.down('KeyT');
  await page.waitForTimeout(300);
  await page.keyboard.up('KeyT');
  await page.keyboard.press('KeyV');
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(700);
  await page.keyboard.up('KeyW');
  const after = await page.evaluate(() => window.__nisDebug());
  expect(after.bodies).toBeLessThanOrEqual(24);
  expect(errors).toEqual([]);
});

test('touch free play exposes grab, throw and hide controls', async ({page}, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('mobile'), 'touch layout only');
  test.setTimeout(240000);
  await page.addInitScript(() => localStorage.setItem('tapeSettings', JSON.stringify({quality: 'low', effects: false})));
  await page.goto('http://127.0.0.1:8080/?debug=1#play');
  await page.tap('#mode-free');
  await page.tap('#start-solo');
  await page.waitForFunction(() => window.__nisDebug?.()?.bodies > 0, null, {timeout: 120000});
  await expect(page.locator('#gravity-grab')).toBeVisible();
  await expect(page.locator('#prop-throw')).toBeVisible();
  await expect(page.locator('#draw-board')).toBeVisible();
  await expect(page.locator('#pad')).toBeVisible();
});
