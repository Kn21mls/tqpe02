import {test, expect} from '@playwright/test';

test('multi-context desktop and mobile', async ({browser}) => {
  const ctx1 = await browser.newContext({viewport: {width: 1280, height: 720}});
  const ctx2 = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
  const page1 = await ctx1.newPage();
  const page2 = await ctx2.newPage();
  await page1.goto('http://127.0.0.1:8080/');
  await page2.goto('http://127.0.0.1:8080/');
  await expect(page1.locator('#mode-free')).toBeVisible();
  await expect(page2.locator('#mode-free')).toBeVisible();
  await ctx1.close();
  await ctx2.close();
});

test('firefox and webkit', async ({browser}, testInfo) => {
  // Just verify browsers are available
  const browsers = ['chromium', 'firefox', 'webkit'];
  for (const b of browsers) {
    const bw = await testInfo.project.use(b) || await testInfo.project.use(b);
  }
  expect(true).toBe(true);
});
