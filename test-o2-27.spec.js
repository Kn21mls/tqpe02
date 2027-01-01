import {test, expect} from '@playwright/test';
import {WebSocket} from 'ws';
import {openMenu} from './menu-helpers.js';

test('the 3D Chaos lobby renders the independent LAN peer name and persists opt-out', async ({page}) => {
  const origin = process.env.NIS_TEST_ROOM_ORIGIN;
  test.skip(!origin, 'requires the local LAN room server');
  test.setTimeout(120000);
  await page.addInitScript(() => {
    localStorage.tapeSettings ||= JSON.stringify({quality: 'low', effects: false, 'school-audio': false});
  });
  await page.goto(new URL('/#play', origin).href);
  await openMenu(page, 'menu-play');
  await page.locator('#mode-chaos').dispatchEvent('click');
  await openMenu(page, 'menu-create');
  await page.locator('#create-room').click();
  await expect(page.locator('#tour')).toHaveClass(/live-view/, {timeout: 60000});
  const code = await page.locator('#school-room-code').textContent();
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}$/);
  const [service, map] = await Promise.all(['/room-service.json', '/school-map.json'].map(async path => {
    const response = await page.request.get(new URL(path, origin).href);
    expect(response.ok()).toBe(true);
    return response.json();
  }));

  // Real second LAN client without a second WebGL renderer. Its feet are the authority's lobby spawn.
  const peer = new WebSocket(service.socketURL, {origin: new URL(origin).origin});
  let hasPose = false, failure;
  peer.on('error', error => { failure = error.message; });
  peer.on('open', () => peer.send(JSON.stringify({type: 'enter', mode: 'chaos', name: 'Vega', version: map.version, code})));
  peer.on('message', text => {
    const event = JSON.parse(text);
    if (event.type === 'error') failure = event.error;
    if (event.type === 'snapshot' && event.game?.lobbySpawn && !hasPose) {
      hasPose = true;
      peer.send(JSON.stringify({type: 'pose', pose: event.game.lobbySpawn}));
    }
  });
  try {
    await expect.poll(() => ({hasPose, failure}), {timeout: 30000}).toEqual({hasPose: true, failure: undefined});
    await page.waitForFunction(() => window.nisRemoteStudents?.()?.length === 1, null, {timeout: 30000});
    const label = page.locator('.player-nameplates').getByText('Vega', {exact: true});
    await expect(label).toHaveCount(1);
    const aim = away => page.evaluate(away => {
      const {camera, requestRender} = window.nisScene();
      const {position: [x, y, z]} = window.nisRemoteStudents()[0];
      if (away) camera.lookAt(2 * camera.position.x - x, camera.position.y, 2 * camera.position.z - z);
      else camera.lookAt(x, y + 1.65, z);
      requestRender();
    }, away);
    await aim(false);
    await expect(label).toBeVisible({timeout: 15000});
    await aim(true);
    await expect(label).toBeHidden();
    await aim(false);
    await expect(label).toBeVisible();

    await page.locator('#game-menu').click();
    await page.locator('[data-pause=settings]').click();
    await page.locator('#player-nameplates').uncheck();
    await expect(page.locator('.player-nameplates')).toBeHidden();
    expect(await page.evaluate(() => JSON.parse(localStorage.tapeSettings)['player-nameplates'])).toBe(false);
    peer.send(JSON.stringify({type: 'leave'}));
    await expect(label).toHaveCount(0);
    const browserSession = page.context();
    await page.close();
    const reopened = await browserSession.newPage();
    await reopened.goto(new URL('/#play', origin).href, {waitUntil: 'domcontentloaded'});
    await reopened.locator('#menu-settings').click();
    await expect(reopened.locator('#player-nameplates')).not.toBeChecked();
  } finally {
    peer.terminate();
  }
});
