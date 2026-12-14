import {test, expect} from '@playwright/test';

test('Living School Play opens the full modes UI and keeps a separate Room 305 shortcut', async ({page}) => {
  const origin = process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080';
  await page.goto(new URL('/welcome.html?mapStream=1', origin).href, {waitUntil: 'domcontentloaded'});
  const play = page.locator('#enter-game');
  for (const id of ['enter-game', 'open-rooms', 'open-room305']) {
    const box = await page.locator('#' + id).boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width + 1);
  }
  await expect(play).toHaveAttribute('href', '/index.html#play');
  await expect(page.locator('#open-room305')).toHaveAttribute('href', '/room-305/index.html?mapStream=1#solo');
  await play.click();
  await expect(page.locator('#screen-play')).toBeVisible();
  await expect(page.locator('#mode-free')).toBeVisible();
  await expect(page.locator('#mode-chaos')).toBeVisible();
  await expect(page.locator('#mode-operators')).toBeVisible();
});
