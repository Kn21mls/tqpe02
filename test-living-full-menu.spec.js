import {test, expect} from '@playwright/test';

test('Landing Free Play launches RC07 directly and keeps the Room 305 shortcut', async ({page}) => {
  const origin = process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080';
  await page.goto(new URL('/welcome.html?mapStream=1', origin).href, {waitUntil: 'domcontentloaded'});
  const play = page.locator('#enter-game');
  for (const id of ['enter-game', 'open-rooms']) {
    const box = await page.locator('#' + id).boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width + 1);
  }
  await expect(play).toHaveAttribute('href', '/room-305/index.html?mapStream=1#solo');
  // On a phone the same link sits in the menu sheet.
  const phone = page.viewportSize().width < 1000;
  if (phone) await page.locator('#open-menu').click();
  const room305 = page.locator(phone ? '#sheet [data-room305]' : '#open-room305');
  await expect(room305).toBeVisible();
  await expect(room305).toHaveAttribute('href', '/room-305/index.html?mapStream=1#solo');
  if (phone) await page.keyboard.press('Escape');
  const manifest = page.waitForResponse(response => new URL(response.url()).pathname === '/room-305/school-map.json');
  await play.click();
  await expect(page).toHaveURL(/\/room-305\/index\.html\?mapStream=1#solo$/);
  const response = await manifest;
  expect(response.ok()).toBe(true);
});

test('Free Play in the full menu loads the current RC07 manifest, keeping menu-only query out', async ({page}) => {
  const origin = process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080';
  await page.goto(new URL('/index.html?play-mode=free&mapStream=1#play', origin).href);
  await expect(page.locator('#mode-free')).toHaveAttribute('aria-pressed', 'true');
  const manifest = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/school-map.json'));
  await page.locator('#start-solo').click();
  await expect(page).toHaveURL(/\/room-305\/index\.html\?mapStream=1&fromModes=1#solo$/);
  const response = await manifest;
  expect(new URL(response.url()).pathname).toBe('/room-305/school-map.json');
  const bytes = await response.json();
  expect(bytes.geometry.sha256).toBe('dd9b24c8d628e0aac8775b1f3d6ed13881e957d46869c39babedc2abccd8f5da');
});

test('a legacy Solo bookmark routes to RC07 but Hunt stays in the full game shell', async ({page}) => {
  const origin = process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080';
  await page.goto(new URL('/index.html#solo', origin).href, {waitUntil:'domcontentloaded'});
  await expect(page).toHaveURL(/\/room-305\/index\.html\?fromModes=1#solo$/);
  await page.goto(new URL('/index.html#hunt', origin).href, {waitUntil:'domcontentloaded'});
  await expect(page).toHaveURL(/\/index\.html#hunt$/);
});
