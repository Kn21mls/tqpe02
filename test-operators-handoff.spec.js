import {test, expect} from '@playwright/test';
import {v108RoomMap} from './room-map-version.js';

const origin = process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080';
for (const outcome of ['available', 'legacy', 'cancel']) {
  test('Operators map handoff waits for a delayed authority · ' + outcome, async ({page}) => {
    const sent = [];
    await page.route('https://fonts.**', route => route.abort());
    await page.addInitScript(() => localStorage.setItem('nisLanguage', 'ru'));
    const socketURL = origin.replace(/^http/, 'ws') + '/room-handoff-test';
    await page.routeWebSocket(/\/room-handoff-test\?/, socket => {
      socket.onMessage(bytes => sent.push(JSON.parse(bytes)));
    });
    await page.route('**/room-service.json', route => route.fulfill({json:{
      kind:'online', protocol:1, modes:['hunt', 'seek'], socketURL, listingURL:'/room-capabilities-test',
    }}));
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    let checking = false;
    await page.route('**/room-capabilities-test?*', async route => {
      const query = new URL(route.request().url()).searchParams;
      if (query.get('mode') === 'operators' && page.url().includes('school=v108')) {
        checking = true;
        await hold;
        if (outcome === 'legacy') return route.fulfill({json:{rooms:[]}});
      }
      return route.fulfill({json:{operators:1, mapVersions:[v108RoomMap]}});
    });
    await page.goto(origin + '/index.html?play-mode=operators#play', {waitUntil:'domcontentloaded'});
    await page.locator('#start-room').click();
    await page.locator('#create-room').click();
    await page.waitForURL(/online\.html\?school=v108/, {waitUntil:'commit'});
    await expect.poll(() => checking).toBe(true);
    expect(sent).toHaveLength(0);
    if (outcome === 'cancel') await page.locator('#cancel-room').click();
    const reply = page.waitForResponse('**/room-capabilities-test?mode=operators*', {timeout:5000});
    release();
    await reply;
    if (outcome === 'available') {
      await expect.poll(() => sent[0]).toMatchObject({type:'enter', mode:'operators', version:v108RoomMap});
      expect(sent.filter(message => message.type === 'enter')).toHaveLength(1);
    } else {
      await expect(page.locator('#cancel-room')).toBeHidden();
      if (outcome === 'legacy') await expect(page.locator('#room-status')).toContainText('версия не поддерживает');
      expect(sent).toHaveLength(0);
    }
  });
}
