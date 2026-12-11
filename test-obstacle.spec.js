import {test, expect} from '@playwright/test';

const entry = new URL('/?obstacle=1&debug=1#play', process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080');
const local = ['localhost', '127.0.0.1'].includes(entry.hostname);

test('solo obstacle course uses real controls and stores a completed route', async ({page}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium' || !local, 'local desktop with review heading hook');
  test.setTimeout(180000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('tapeSettings', JSON.stringify({quality:'potato', effects:false})));
  await page.goto(entry.href);
  await page.waitForFunction(() => typeof document.querySelector('#start-solo')?.onclick === 'function');
  await page.click('#start-solo');
  await page.waitForSelector('#tour.live-view', {timeout:120000});
  await page.waitForFunction(() => window.__nisDebug?.()?.cells > 0, null, {timeout:120000});
  await page.locator('#viewport canvas').click({position: {x:40, y:80}});
  await page.waitForFunction(() => document.pointerLockElement !== null);
  await page.keyboard.press('KeyG');
  const score = page.locator('#basket-score');
  await expect(score).toContainText('1/3');
  for (let gate = 0; gate < 3; gate++) {
    // Review helper sets only heading at the actual current position. The browser sends real movement/jump input.
    await page.evaluate(() => {
      const {scene, camera} = window.nisScene();
      let point;
      scene.traverse(o => { if (o.visible && o.name === 'nis-obstacle-gate') point = o.position; });
      const from = camera.position.toArray();
      window.nisFurnitureAim(from, [point.x, from[1], point.z]);
    });
    if (gate === 1) {
      await page.keyboard.down('KeyW');
      try {
        await page.waitForFunction(() => {
          const {scene,camera} = window.nisScene();
          let near = false;
          scene.traverse(o => {
            if (o.visible && o.name === 'nis-obstacle-gate') {
              near = Math.hypot(o.position.x-camera.position.x, o.position.z-camera.position.z) < .93;
            }
          });
          return near;
        }, null, {timeout: 20_000});
        await page.keyboard.press('Space');
        await expect(score).toContainText('3/3', {timeout: 20_000});
      } finally { await page.keyboard.up('KeyW'); }
    } else {
      await page.keyboard.down('KeyW');
      try {
        await expect(score).toContainText(gate === 0 ? '2/3' : 'лучший', {timeout: 20_000});
      } finally { await page.keyboard.up('KeyW'); }
    }
  }
  expect(await page.evaluate(() =>
    Object.keys(localStorage).some(key => key.startsWith('nis-obstacle-v1:') && +localStorage.getItem(key) > 0))).toBe(true);
  expect(errors).toEqual([]);
});
