import {test, expect} from '@playwright/test';

const origin = process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080';
const home = new URL('/welcome.html', origin).href;
// Where the flight stands, 0 to 9.8, set the way a visitor would: by scrolling.
const flyTo = (page, t) => page.evaluate(async T => {
  const root = document.documentElement;
  scrollTo(0, T / 9.8 * (root.scrollHeight - innerHeight));
  await new Promise(done => setTimeout(done, 1400));
}, t);
const inView = async (page, locator) => {
  const box = await locator.boundingBox(), size = page.viewportSize();
  expect(box).not.toBeNull();
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.y).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height + 1);
};

test.beforeEach(async ({page}) => {
  // The hand-over to Free Play is not what these tests are about.
  await page.route('**/room-305/early.json', route => route.fulfill({json: []}));
});

test('scrolling plays the film and brings each part of the menu within reach', async ({page}) => {
  const problems = [];
  page.on('pageerror', error => problems.push(error.message));
  await page.goto(home);
  await inView(page, page.locator('#enter-game'));
  await expect(page.locator('#film')).toHaveClass(/is-on/, {timeout: 15000});
  const picture = () => page.evaluate(() => {
    const small = document.createElement('canvas');
    small.width = 32; small.height = 18;
    const pen = small.getContext('2d');
    pen.drawImage(document.getElementById('film'), 0, 0, 32, 18);
    return [...pen.getImageData(0, 0, 32, 18).data].filter((_, i) => i % 4 === 0);
  });
  const corridor = await picture();
  await flyTo(page, 5.3);
  await expect(page.locator('#hero')).toBeHidden();
  await inView(page, page.locator('#zone [data-room305]'));
  const room = await picture();
  expect(room.reduce((sum, v, i) => sum + Math.abs(v - corridor[i]), 0) / room.length).toBeGreaterThan(8);
  await flyTo(page, 6.98);
  await expect(page.locator('#zone')).toBeHidden();
  for (const mode of ['free', 'hunt', 'chaos', 'seek', 'operators']) await inView(page, page.locator(`#plans [data-mode=${mode}]`));
  await flyTo(page, 9.8);
  await expect(page.locator('#plans [data-mode=hunt]')).toBeHidden();
  await inView(page, page.locator('#slide-2 [data-rooms=create]'));
  await inView(page, page.locator('#slide-2 [data-rooms=join]'));
  await flyTo(page, 0);
  await inView(page, page.locator('#enter-game'));
  expect(problems).toEqual([]);
});

test('a number key picks a mode and Enter plays it', async ({page}) => {
  await page.goto(home);
  await page.keyboard.press('3');
  await expect(page.locator('#plans .is-chosen')).toHaveAttribute('data-mode', 'chaos');
  await expect(page.locator('#enter-game')).toHaveAttribute('href', '/index.html?play-mode=chaos#play');
  await expect(page.locator('#open-rooms')).toHaveAttribute('href', '/index.html?entry=join&play-mode=chaos');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/index\.html\?play-mode=chaos#play$/);
  await expect(page.locator('#mode-chaos')).toHaveAttribute('aria-pressed', 'true');
});

test('a card in the fan opens its mode', async ({page}) => {
  await page.goto(home);
  await flyTo(page, 6.98);
  await page.locator('#plans [data-mode=hunt]').click();
  await expect(page).toHaveURL(/\/index\.html\?play-mode=hunt#play$/);
});

test('settings stay after a reload and the game speaks the chosen language', async ({page}) => {
  await page.goto(home);
  await page.locator('#open-menu').click();
  await page.locator('#language').click();
  await expect(page.locator('#enter-game')).toContainText('Play');
  await page.locator('#motion').click();
  await page.locator('#sheet form button').click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('html')).toHaveClass(/is-calm/);
  await expect(page.locator('#anomalies')).toBeDisabled();
  await page.goto(new URL('/index.html?entry=about', origin).href);
  await expect(page.locator('#game-language')).toHaveValue('en');
});

test('without the film the still corridor and every link remain', async ({page}) => {
  await page.route('**/landing/flight-*.bin', route => route.abort());
  await page.goto(home);
  await flyTo(page, 6.98);
  await expect(page.locator('#film')).not.toHaveClass(/is-on/);
  await expect(page.locator('#plate')).toBeVisible();
  await inView(page, page.locator('#plans [data-mode=seek]'));
});

test('the 3D view is still there and leads back', async ({page}) => {
  await page.goto(new URL('/look.html', origin).href, {waitUntil: 'domcontentloaded'});
  await page.locator('#open-title').click();
  await expect(page).toHaveURL(/\/welcome\.html$/);
});
