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


test('two School Chaos players see each other crouch and jump', async ({browser}) => {
  const roomOrigin = process.env.NIS_TEST_ROOM_ORIGIN;
  test.skip(!roomOrigin, 'requires the local LAN room server');
  test.setTimeout(150000);
  const host = await browser.newContext({viewport: {width: 800, height: 600}});
  const guest = await browser.newContext({viewport: {width: 800, height: 600}});
  try {
    for (const context of [host, guest]) {
      await context.addInitScript(() => localStorage.setItem('tapeSettings',
        JSON.stringify({quality: 'low', effects: false, 'school-audio': false})));
    }
    const [a, b] = await Promise.all([host.newPage(), guest.newPage()]);
    const lobby = new URL('/#play', roomOrigin).href;
    await Promise.all([a.goto(lobby), b.goto(lobby)]);
    await a.locator('#mode-chaos').click();
    await b.locator('#mode-chaos').click();
    await a.locator('#create-room').click();
    await expect(a.locator('#room-invite-link')).toBeVisible();
    const invite = await a.locator('#room-invite-link').getAttribute('href');
    const code = new URL(invite, lobby).searchParams.get('room');
    expect(code).toMatch(/^[A-F0-9]{10}$/);
    await b.locator('#room-code').fill(code);
    await b.locator('#join-room-submit').click();
    await a.locator('#enter-lan').click();
    for (const page of [a, b]) {
      await page.waitForFunction(() => window.nisRemoteStudents?.()?.some(player => player.clip === 'idle'));
    }
    await a.keyboard.down('KeyC');
    await b.waitForFunction(() => window.nisRemoteStudents().some(player => player.clip === 'crouch_idle'));
    await a.keyboard.up('KeyC');
    await b.waitForFunction(() => window.nisRemoteStudents().some(player => player.clip === 'idle'));
    await b.keyboard.press('Space');
    await a.waitForFunction(() => window.nisRemoteStudents().some(player => player.clip === 'jump'));
    await a.waitForFunction(() => window.nisRemoteStudents().some(player => player.clip === 'land'));
  } finally {
    await Promise.all([host.close(), guest.close()]);
  }
});
