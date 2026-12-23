import {test, expect} from '@playwright/test';

const origin = process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080';
const upright = {width: 390, height: 844}, sideways = {width: 844, height: 390};
test.use({deviceScaleFactor: 1});
test.beforeEach(({}, info) => {
  test.skip(!['mobile-chrome', 'mobile-safari'].includes(info.project.name), 'touch profile only');
});

for (const [page_, inside] of [['/welcome.html', '#enter-game'], ['/index.html#play', '#start-solo'], ['/look.html', '#enter-game']]) {
  test(`${page_} works in landscape only`, async ({page}) => {
    await page.setViewportSize(upright);
    await page.goto(new URL(page_, origin).href, {waitUntil: 'domcontentloaded'});
    const turn = page.locator('#turn-phone');
    await expect(turn).toBeVisible();
    await expect(turn).toContainText('Поверни телефон');
    await expect(page.locator(inside)).toBeHidden();
    await page.setViewportSize(sideways);
    await expect(turn).toBeHidden();
    await expect(page.locator(inside)).toBeVisible();
    await page.setViewportSize(upright);
    await expect(turn).toBeVisible();
    await expect(page.locator(inside)).toBeHidden();
  });
}

test('an open dialog never covers the turn screen, and English is honoured', async ({page}) => {
  await page.setViewportSize(sideways);
  await page.addInitScript(() => localStorage.setItem('nisLanguage', 'en'));
  await page.goto(new URL('/index.html#play', origin).href);
  await page.locator('#game-lobby[data-ready]').waitFor({state: 'attached'});
  await page.locator('#menu-settings').tap();
  await expect(page.locator('#panel')).toBeVisible();
  await page.setViewportSize(upright);
  await expect(page.locator('#panel')).toBeHidden();
  await expect(page.getByText('Turn your phone')).toBeVisible();
  await page.setViewportSize(sideways);
  await expect(page.locator('#panel')).toBeVisible();
});

test('turning a phone upright pauses the game', async ({page}) => {
  test.setTimeout(90000);
  await page.setViewportSize(sideways);
  await page.goto(new URL('/room-305/index.html#solo', origin).href);
  await page.locator('#tour.live-view').waitFor({timeout: 60000});
  await expect(page.locator('#pause-view')).toBeHidden();
  await page.setViewportSize(upright);
  await expect(page.locator('#turn-phone')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.getElementById('pause-view').open)).toBe(true);
  await page.setViewportSize(sideways);
  await expect(page.locator('#resume')).toBeVisible();
  await page.locator('#resume').tap();
  await expect(page.locator('#pause-view')).toBeHidden();
});
