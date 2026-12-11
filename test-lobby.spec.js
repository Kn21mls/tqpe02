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
