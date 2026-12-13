import {test, expect} from '@playwright/test';

const origin = process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080';
test.use({deviceScaleFactor: 1});

test('portrait menu is usable, landscape removes the in-game loading cue, and portrait can be kept', async ({page}, info) => {
  test.skip(!['mobile-chrome', 'mobile-safari'].includes(info.project.name), 'touch profile only');
  await page.setViewportSize({width:375,height:667});
  await page.addInitScript(() => localStorage.setItem('nisLanguage', 'en'));
  let release;
  const delayGeometry = new Promise(resolve => { release = resolve; });
  await page.route('**/maps/*.glb', async route => {
    // Keep the ordinary loading screen visible across orientation changes.
    // Nothing about the orientation feature or DOM is mocked.
    await delayGeometry;
    await route.abort().catch(() => {});
  });
  try {
    await page.goto(new URL('/#play', origin).href);
    const cue = page.locator('#touch-orientation');
    await expect(cue).toBeHidden();
    await page.locator('#game-lobby[data-ready]').waitFor({state:'attached'});
    const play = page.locator('#menu-play');
    if (await play.isVisible()) await play.tap();
    await page.locator('#start-solo').tap();
    await expect(cue.getByText('Turn your phone')).toBeVisible();
    const keepPortrait = cue.getByRole('button',{name:'Keep portrait'});
    expect((await keepPortrait.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await page.setViewportSize({width:667,height:375});
    await expect(cue).toBeHidden();
    await page.setViewportSize({width:375,height:667});
    await expect(keepPortrait).toBeVisible();
    await keepPortrait.tap();
    await expect(cue).toBeHidden();
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('nis-touch-orientation-dismissed'))).toBe('1');
    await expect(page.locator('#loading-leave')).toBeVisible();
    await expect(page.locator('#loading-leave')).toBeFocused();
  } finally { release(); }
});
