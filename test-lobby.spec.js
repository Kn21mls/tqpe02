import {test, expect} from '@playwright/test';
import {openMenu} from './menu-helpers.js';
test('loads lobby', async ({page}) => {
  await page.goto('http://127.0.0.1:8080/');
  await openMenu(page, 'menu-play');
  await expect(page.locator('#mode-free')).toBeVisible();
  await expect(page.locator('#mode-hunt')).toBeVisible();
  await expect(page.locator('#mode-chaos')).toBeVisible();
  await expect(page.locator('#mode-seek')).toBeVisible();
  await expect(page.locator('#mode-operators')).toBeVisible();
});

test('returning to the title restores the menu control that opened the screen', async ({page}) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({width, height: 844});
    await page.goto('http://127.0.0.1:8080/');
    await expect(page.locator('#game-lobby')).toHaveAttribute('data-ready', '1');
    for (const [id, pane, action] of [
      ['menu-create', 'create-room', async () => page.keyboard.press('Escape')],
      ['menu-join', 'room-code', async () => page.evaluate(() => history.back())],
      ['menu-about', 'screen-about', async () => page.locator('#screen-about .back').click()],
    ]) {
      const opener = page.locator('#' + id);
      await opener.focus();
      await opener.press('Enter');
      await expect(page.locator('#' + pane)).toBeVisible();
      await action();
      await expect(opener).toBeFocused();
    }
    await page.goto('http://127.0.0.1:8080/?room=ABCDEF0123');
    await expect(page.locator('#room-code')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#menu-play')).toBeFocused();
  }
});
