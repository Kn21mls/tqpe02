import {test, expect} from '@playwright/test';

const entry = new URL('/?obstacle=1&localProgress=1&debug=1#play', process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080');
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
  await page.waitForFunction(() => Boolean(window.nisScene?.()?.camera), null, {timeout:120000});
  await page.locator('#viewport canvas').click({position: {x:40, y:80}});
  await page.waitForFunction(() => document.pointerLockElement !== null);
  await page.waitForTimeout(250);
  await page.keyboard.press('KeyG');
  const score = page.locator('#basket-score');
  await expect(score).toContainText('0 XP');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('nis:localProgress', {detail:{xp:999}})));
  await expect(score).toContainText('0 XP');
  await expect(score).toContainText('1/3');
  for (let gate = 0; gate < 3; gate++) {
    // Stage at the trailing edge of each real gate so software rendering
    // need not run the entire approach. All crossings still use trusted input.
    await page.evaluate(gate => {
      const {scene, camera} = window.nisScene();
      let point;
      scene.traverse(o => { if (o.visible && o.name === 'nis-obstacle-gate') point = o.position; });
      const dx = point.x - camera.position.x, dz = point.z - camera.position.z;
      const length = Math.hypot(dx, dz), distance = gate === 1 ? .80 : .65;
      const y = point.y + 1.62 - (gate === 1 ? .30 : .018);
      const from = [point.x - dx / length * distance, y, point.z - dz / length * distance];
      window.nisFurnitureAim(from, [point.x, y, point.z]);
    }, gate);
    if (gate === 1) {
      await page.keyboard.down('KeyW');
      try {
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
  await expect(score).toContainText('15 XP');
  await expect(score).toContainText('Полоса пройдена');
  expect(await page.evaluate(() => Number(localStorage.getItem('nis-local-earned-v1:first-course')))).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
