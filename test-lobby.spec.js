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

test('Operators rechecks availability after an upgrade and rollback', async ({page}) => {
  let requests = 0;
  await page.route('**/room-service.json', route => route.fulfill({json: {
    kind: 'online', protocol: 1, modes: ['hunt', 'chaos', 'seek'],
    socketURL: 'ws://127.0.0.1:8080/socket', listingURL: '/operators-status-test',
  }}));
  await page.route('**/operators-status-test?*', async route => {
    requests++;
    await route.fulfill({json: requests === 2 ? {operators: 1, rooms: []} : {rooms: []}});
  });
  await page.goto('http://127.0.0.1:8080/');
  await openMenu(page, 'menu-play');
  await expect.poll(() => requests).toBe(1);
  const operators = page.locator('#mode-operators');
  await operators.click();
  await expect(page.locator('#solo-intro')).toContainText('недоступны');
  await expect(page.locator('#start-room')).toBeHidden();
  await page.locator('#mode-chaos').click();
  await expect(page.locator('#start-room')).toBeVisible();
  await expect.poll(async () => {
    await operators.click();
    return requests;
  }, {intervals: [250, 500, 1000], timeout: 6000}).toBe(2);
  await expect(page.locator('#start-room')).toBeVisible();
  await expect(page.locator('#solo-intro')).toContainText('NIS Tube');
  expect(requests).toBe(2);
  // Emulate a public Worker rollback without reloading the browser tab.
  await page.locator('#mode-chaos').click();
  await expect.poll(async () => {
    await operators.click();
    return requests;
  }, {intervals: [250, 500, 1000], timeout: 6000}).toBe(3);
  await expect(page.locator('#start-room')).toBeHidden();
  await expect(page.locator('#solo-intro')).toContainText('недоступны');
  await page.locator('#mode-chaos').click();
  await expect(page.locator('#start-room')).toBeVisible();
  expect(requests).toBe(3);
});
