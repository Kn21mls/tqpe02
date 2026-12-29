import {test, expect} from '@playwright/test';

const origin = process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080';
const soloDigest = 'e882bb31e690fcdc';
const roundDigest = 'dd9b24c8d628e0aa';

function mapResponse(page, file) {
  return page.waitForResponse(response => new URL(response.url()).pathname === '/room-305/' + file);
}

test('Free Play and the Room 305 shortcut lead to v107 from the title', async ({page}) => {
  await page.goto(new URL('/welcome.html', origin).href);
  await expect(page.locator('#zone [data-room305]')).toHaveAttribute('href', '/room-305/index.html#solo');
  await page.locator('#open-menu').click();
  const manifest = mapResponse(page, 'school-v107.json');
  await page.locator('#sheet [data-mode="free"]').click();
  await expect(page).toHaveURL(/\/room-305\/index\.html#solo$/);
  const response = await manifest;
  expect(response.ok()).toBe(true);
  expect((await response.json()).geometry.sha256).toMatch(new RegExp('^' + soloDigest));
});

test('Free Play in the full menu uses the Solo route and drops the mode selector query', async ({page}) => {
  await page.goto(new URL('/index.html?play-mode=free&mapStream=1#play', origin).href);
  await expect(page.locator('#mode-free')).toHaveAttribute('aria-pressed', 'true');
  const play = page.locator('#start-solo');
  await expect(play).toBeEnabled();
  await play.press('Enter');
  await expect(page).toHaveURL(/\/room-305\/index\.html\?mapStream=1&fromModes=1#solo$/);
});

test('legacy Solo and Hunt bookmarks open their respective school maps', async ({page}) => {
  test.setTimeout(55_000);
  await page.goto(new URL('/index.html#solo', origin).href, {waitUntil:'commit'});
  await expect(page).toHaveURL(/\/room-305\/index\.html\?fromModes=1#solo$/, {timeout:20_000});
  const manifest = mapResponse(page, 'school-map.json');
  await page.goto(new URL('/index.html#hunt', origin).href, {waitUntil:'commit'});
  await expect(page).toHaveURL(/\/room-305\/index\.html\?fromModes=1#hunt$/, {timeout:20_000});
  expect((await (await manifest).json()).geometry.sha256).toMatch(new RegExp('^' + roundDigest));
});
