import {test, expect} from '@playwright/test';
import {openMenu} from './menu-helpers.js';

test('two School Chaos clients invite, lock choices and reveal a lobby RPS result', async ({browser}) => {
  const origin = process.env.NIS_TEST_ROOM_ORIGIN;
  test.skip(!origin, 'requires the local LAN room server');
  test.setTimeout(150_000);
  const contexts = await Promise.all(Array.from({length: 2},
    () => browser.newContext({viewport: {width: 700, height: 480}})));
  try {
    for (const context of contexts) {
      await context.addInitScript(() => localStorage.setItem('tapeSettings',
        JSON.stringify({quality: 'low', effects: false, 'school-audio': false})));
    }
    const [a, b] = await Promise.all(contexts.map(context => context.newPage()));
    const opponentLocked = new Promise(resolve => {
      b.on('websocket', socket => socket.on('framereceived', ({payload}) => {
        const game = JSON.parse(payload).game;
        if (game?.rps?.stage === 'choose' && game.rps.opponentLocked) resolve();
      }));
    });
    const lobby = new URL('/#play', origin).href;
    await Promise.all([a.goto(lobby), b.goto(lobby)]);
    await Promise.all([a, b].map(async page => { await openMenu(page, 'menu-play'); await page.locator('#mode-chaos').dispatchEvent('click'); }));
    await openMenu(a, 'menu-create');
    await a.locator('#create-room').click();
    await expect(a.locator('#tour')).toHaveClass(/live-view/, {timeout: 60_000});
    const code = await a.locator('#school-room-code').textContent();
    await openMenu(b, 'menu-join');
    await b.locator('#room-code').fill(code);
    await b.locator('#join-room-submit').click();
    await expect(b.locator('#tour')).toHaveClass(/live-view/, {timeout: 60_000});
    const host = a.locator('#rps-hud'), guest = b.locator('#rps-hud');
    await expect(host.locator('summary')).toBeVisible({timeout: 15_000});
    await host.locator('summary').focus();
    await a.keyboard.press('Space');
    await expect(host).toHaveAttribute('open', '');
    await host.getByRole('button', {name: 'Пригласить'}).click();
    await guest.getByRole('button', {name: 'Принять'}).click();
    const guestChoice = guest.getByRole('button', {name: 'Ножницы', exact: true});
    await guestChoice.focus();
    await host.getByRole('button', {name: 'Камень', exact: true}).focus();
    await a.keyboard.press('Space');
    await expect(host.getByRole('status')).toHaveText('Выбор принят. Ждём соперника.');
    await expect(guest.getByRole('status')).toHaveText('Сделай выбор:');
    await opponentLocked;
    // Let the received room view update the HUD before checking its focus.
    await b.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    await expect(guestChoice).toBeFocused();
    await b.keyboard.press('Space');
    await expect(host.getByRole('status')).toHaveText('Победа: Камень против Ножницы');
    await expect(guest.getByRole('status')).toHaveText('Поражение: Ножницы против Камень');
  } finally { await Promise.all(contexts.map(context => context.close())); }
});
