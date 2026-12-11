import {test, expect} from '@playwright/test';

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
    const lobby = new URL('/#play', origin).href;
    await Promise.all([a.goto(lobby), b.goto(lobby)]);
    await Promise.all([a.locator('#mode-chaos').click(), b.locator('#mode-chaos').click()]);
    await a.locator('#create-room').click();
    await expect(a.locator('#tour')).toHaveClass(/live-view/, {timeout: 60_000});
    const code = await a.locator('#school-room-code').textContent();
    await b.locator('#room-code').fill(code);
    await b.locator('#join-room-submit').click();
    await expect(b.locator('#tour')).toHaveClass(/live-view/, {timeout: 60_000});
    const host = a.locator('#rps-hud'), guest = b.locator('#rps-hud');
    await expect(host.locator('summary')).toBeVisible({timeout: 15_000});
    await host.locator('summary').click();
    await host.getByRole('button', {name: 'Пригласить'}).click();
    await guest.getByRole('button', {name: 'Принять'}).click();
    await host.getByRole('button', {name: 'Камень', exact: true}).click();
    await expect(host.getByRole('status')).toHaveText('Выбор принят. Ждём соперника.');
    await expect(guest.getByRole('status')).toHaveText('Сделай выбор:');
    await guest.getByRole('button', {name: 'Ножницы', exact: true}).click();
    await expect(host.getByRole('status')).toHaveText('Победа: Камень против Ножницы');
    await expect(guest.getByRole('status')).toHaveText('Поражение: Ножницы против Камень');
  } finally { await Promise.all(contexts.map(context => context.close())); }
});
