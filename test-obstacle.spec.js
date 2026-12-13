import {test, expect} from '@playwright/test';
import {openMenu} from './menu-helpers.js';

const game = new URL('/#play', process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080');
const local = ['localhost', '127.0.0.1'].includes(game.hostname);

test('the default solo menu launches the obstacle course and records three real gates', async ({page}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium' || !local, 'local desktop heading instrumentation');
  test.setTimeout(180000);
  await page.setViewportSize({width: 640, height: 420});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('tapeSettings', JSON.stringify({quality: 'potato', effects: false})));
  await page.goto(game.href);
  await openMenu(page, 'menu-play');
  await page.click('#start-solo');
  await page.waitForSelector('#tour.live-view', {timeout: 120000});
  const pause = page.locator('#game-menu');
  const action = page.locator('#game-actions [data-activity="obstacle"]');
  const status = page.locator('#obstacle-challenge-status');
  await pause.click();
  await expect(action).toBeVisible();
  await action.click();
  await expect(status).toContainText('таймер запустится');
  await expect(page.locator('#obstacle-guide')).toContainText('→');
  await page.locator('#viewport canvas').click({position: {x:40, y:80}});
  await page.waitForFunction(() => document.pointerLockElement !== null);

  for (let index = 0; index < 3; index++) {
    // Only the local heading is set for a repeatable route. The player's
    // position, air time, collisions and gate completion come from normal input.
    await page.evaluate(() => {
      const {scene, camera} = window.nisScene();
      const {x, z} = scene.getObjectByName('nis-obstacle-gate').position;
      window.nisFurnitureAim(camera.position.toArray(), [x, camera.position.y, z]);
    });
    await page.keyboard.down('KeyW');
    try {
      if (index === 1) {
        await page.waitForFunction(() => {
          const {scene, camera} = window.nisScene();
          const p = scene.getObjectByName('nis-obstacle-gate').position;
          return Math.hypot(p.x - camera.position.x, p.z - camera.position.z) < .92;
        }, null, {timeout: 25000});
        await page.keyboard.press('Space');
      }
      await expect(status).toContainText(['2/3', '3/3', 'рекорд'][index], {timeout: 25000});
    } finally { if (!page.isClosed()) await page.keyboard.up('KeyW').catch(() => {}); }
  }
  expect(await page.evaluate(() =>
    Object.keys(localStorage).some(key => key.startsWith('nis-obstacle-v2:') && +localStorage.getItem(key) > 0))).toBe(true);
  expect(errors).toEqual([]);
});
