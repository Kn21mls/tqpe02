import {test, expect} from '@playwright/test';
import {openMenu} from './menu-helpers.js';

const origin = process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080';
test('loads lobby', async ({page}) => {
  await page.goto(origin + '/');
  await openMenu(page, 'menu-play');
  await expect(page.locator('#mode-free')).toBeVisible();
  await expect(page.locator('#mode-hunt')).toBeVisible();
  await expect(page.locator('#mode-seek')).toBeVisible();
  // Shelved: working, but offered only to somebody who came with the link.
  for (const mode of ['chaos', 'operators']) await expect(page.locator('#mode-' + mode)).toBeHidden();
  await page.goto(origin + '/index.html?play-mode=chaos#play');
  await expect(page.locator('#mode-chaos')).toBeVisible();
  await expect(page.locator('#mode-chaos')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#mode-operators')).toBeHidden();
});

test('exiting a room panel or invite returns to the only title screen', async ({page}) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({width, height: 844});
    await page.goto(origin + '/index.html?entry=create');
    await expect(page.locator('#create-room')).toBeVisible();
    await expect(page.locator('.menu-head')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('#enter-game')).toBeVisible();
    await page.goto(origin + '/?room=ABCDEF0123');
    await expect(page.locator('#room-code')).toBeFocused();
    await page.locator('.room-console__home').click();
    await expect(page.locator('#enter-game')).toBeVisible();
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
  // Straight to the lobby: the title screen asks for the room list too.
  await page.goto(origin + '/index.html#play');
  await page.locator('#game-lobby[data-ready]').waitFor({state: 'attached'});
  await expect.poll(() => requests).toBe(1);
  const operators = page.locator('#mode-operators');
  await operators.dispatchEvent('click');
  await expect(page.locator('#solo-intro')).toContainText('версия не поддерживает «Операторов»');
  await expect(page.locator('#start-room')).toBeHidden();
  await page.locator('#mode-chaos').dispatchEvent('click');
  await expect(page.locator('#start-room')).toBeVisible();
  await expect.poll(async () => {
    await operators.dispatchEvent('click');
    return requests;
  }, {intervals: [250, 500, 1000], timeout: 6000}).toBe(2);
  await expect(page.locator('#start-room')).toBeVisible();
  await expect(page.locator('#solo-intro')).toContainText('NIS Tube');
  expect(requests).toBe(2);
  // Emulate a public Worker rollback without reloading the browser tab.
  await page.locator('#mode-chaos').dispatchEvent('click');
  await expect.poll(async () => {
    await operators.dispatchEvent('click');
    return requests;
  }, {intervals: [250, 500, 1000], timeout: 6000}).toBe(3);
  await expect(page.locator('#start-room')).toBeHidden();
  await expect(page.locator('#solo-intro')).toContainText('версия не поддерживает «Операторов»');
  await page.locator('#mode-chaos').dispatchEvent('click');
  await expect(page.locator('#start-room')).toBeVisible();
  expect(requests).toBe(3);
});
