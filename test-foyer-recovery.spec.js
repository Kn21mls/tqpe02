import {test, expect} from '@playwright/test';

const origin = process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080';

test('Hunt allows walking through a stalled download and retries only the missing part', async ({page}, info) => {
  test.skip(info.project.name !== 'chromium', 'Desktop Chromium network interruption');
  test.setTimeout(90000);
  const counts = {}, errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('tapeSettings', JSON.stringify({quality:'low'}));
    localStorage.setItem('nisLanguage', 'ru');
  });
  let resume;
  const offline = new Promise(resolve => { resume = resolve; });
  await page.route(/\/maps\/start-\w+\/(pack[012]|whole)-.*\.bin$/, async route => {
    const name = route.request().url().split('/').at(-1).split('-')[0];
    const attempt = counts[name] = (counts[name] ?? 0) + 1;
    if (name !== 'pack0') await offline;
    if (name === 'pack2' && attempt === 1) return route.abort('connectionreset');
    await route.continue();
  });
  try {
    await page.goto(origin + '/room-305/index.html#hunt', {waitUntil:'domcontentloaded'});
    await expect(page.locator('#tour[data-foyer]')).toBeVisible({timeout:40000});
    await expect(page.locator('#school-arrival')).toContainText(/Карта.*МБ/);
    await expect(page.locator('.hud-tasks')).toBeHidden();
    await page.keyboard.press('KeyW');
  } finally { resume(); }
  await expect(page.locator('.hud-tasks')).toContainText('Щиток 3', {timeout:40000});
  await expect(page.locator('#school-arrival')).toBeHidden();
  expect(counts).toEqual({pack0:1, pack1:1, pack2:2, whole:1});
  expect(await page.evaluate(() => performance.getEntriesByName('nis-round:raised').length)).toBe(1);
  expect(errors).toEqual([]);
});
