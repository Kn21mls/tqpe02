import {expect, test} from '@playwright/test';
import {guideStorageKey} from './onboarding.js';

const origin = process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080';

test('first-time tips can be skipped, remain skipped after reload, and restart', async ({page}) => {
  // The settings are a local option, independent of the room service.
  await page.route('**/room-service.json', route => route.fulfill({status:404}));
  await page.goto(origin + '/index.html#play');
  await page.locator('#game-language').selectOption('en');
  await page.locator('#menu-settings').click();
  const group = page.locator('.context-guide-settings');
  const skip = group.getByRole('button', {name:'Skip tips'});
  const restart = group.getByRole('button', {name:'Restart tips'});
  await expect(skip).toBeEnabled();
  await skip.click();
  await expect(restart).toBeFocused();
  await expect(group.getByRole('status')).toHaveText('Tips are off.');
  await page.reload();
  await page.locator('#menu-settings').click();
  await expect(skip).toBeDisabled();
  await restart.click();
  await expect(skip).toBeEnabled();
  await expect(group.getByRole('status')).toContainText('Tips restart');
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), guideStorageKey))
    .toEqual({disabled:false, done:[]});
});
