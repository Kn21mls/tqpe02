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

// How far the film's picture is from another one, in brightness steps.
const picture = page => page.evaluate(() => {
  const small = document.createElement('canvas');
  small.width = 32; small.height = 18;
  const pen = small.getContext('2d');
  pen.drawImage(document.getElementById('film'), 0, 0, 32, 18);
  return [...pen.getImageData(0, 0, 32, 18).data].filter((_, i) => i % 4 === 0);
});
const apart = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;

test('scrolling plays the film and brings each part of the menu within reach', async ({page}) => {
  const problems = [];
  page.on('pageerror', error => problems.push(error.message));
  await page.goto(home);
  await inView(page, page.locator('#enter-game'));
  await expect(page.locator('#film')).toHaveClass(/is-on/, {timeout: 15000});
  const corridor = await picture(page);
  await flyTo(page, 5.3);
  await expect(page.locator('#hero')).toBeHidden();
  await inView(page, page.locator('#zone [data-room305]'));
  await expect.poll(async () => apart(await picture(page), corridor)).toBeGreaterThan(8);
  await flyTo(page, 6.98);
  await expect(page.locator('#zone')).toBeHidden();
  for (const mode of ['free', 'hunt', 'seek', 'operators']) await inView(page, page.locator(`#plans [data-mode=${mode}]`));
  await flyTo(page, 9.8);
  await expect(page.locator('#plans [data-mode=hunt]')).toBeHidden();
  await inView(page, page.locator('#slide-2 [data-rooms=create]'));
  await inView(page, page.locator('#slide-2 [data-rooms=join]'));
  await flyTo(page, 0);
  await inView(page, page.locator('#enter-game'));
  expect(problems).toEqual([]);
});

test('the first 150 KB of the film already show every scene', async ({page}) => {
  // A connection that stalls: the film stops after its first pictures.
  await page.route('**/landing/flight-*.bin', async route => {
    const response = await route.fetch();
    await route.fulfill({response, body: (await response.body()).subarray(0, 150e3)});
  });
  await page.goto(home);
  await expect(page.locator('#film')).toHaveClass(/is-on/, {timeout: 15000});
  const scenes = [await picture(page)];
  for (const t of [5.3, 8.5]) {
    await flyTo(page, t);
    for (const other of scenes) await expect.poll(async () => apart(await picture(page), other)).toBeGreaterThan(8);
    scenes.push(await picture(page));
  }
});

test('pressing the picture walks from scene to scene, and only the picture does', async ({page, isMobile}) => {
  const at = () => page.evaluate(() => scrollY / (document.documentElement.scrollHeight - innerHeight) * 9.8);
  const press = (x, y) => isMobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
  const {width, height} = page.viewportSize();
  // Bare picture at every stop but the cards on a low phone: they fill it, and the arrow leads on.
  const bare = height < 300 ? [width * .81, height * .63] : [width / 2, 90];
  await page.goto(home);
  const hint = page.locator('#next span');
  await expect(hint).toHaveCSS('opacity', '1');
  await inView(page, hint);
  const code = await page.locator('#open-rooms').boundingBox(), named = await hint.boundingBox();
  expect(code.x + code.width <= named.x || code.y + code.height <= named.y).toBe(true);
  for (const stop of [5.3, 6.98, 8.5, 9.8]) {
    if (isMobile && stop === 8.5) await page.locator('#next').tap();
    else await press(...bare);
    await expect.poll(at, {timeout: 8000}).toBeGreaterThan(stop - .05);
    await page.waitForTimeout(700);
    expect(await at()).toBeLessThan(stop + .05);
    if (stop === 5.3) await expect(hint).toHaveCSS('opacity', '0');
    if (stop === 6.98) { // Between two cards is a miss, not a wish to leave. (A phone would pull a real tap onto a card.)
      await page.locator('#plans ul').dispatchEvent('click');
      await page.waitForTimeout(400);
      expect(await at()).toBeLessThan(7.03);
    }
  }
  await press(...bare);
  await page.waitForTimeout(400);
  expect(await at()).toBeGreaterThan(9.75);
  await expect(page).toHaveURL(home);
});

test('the menu answers to arrows, and its last line opens the settings', async ({page, isMobile}) => {
  test.skip(isMobile, 'keyboard');
  await page.goto(home);
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#menu [data-fly=modes]')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#enter-game')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('#open-settings')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#language')).toBeFocused();
  await page.waitForTimeout(500); // The sheet slides in.
  await inView(page, page.locator('#motion'));
  await page.keyboard.press('Escape');
  await expect(page.locator('#sheet')).toBeHidden();
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('left alone, the corridor loses its far lamps, and walking on brings them back', async ({page}) => {
  await page.addInitScript(() => { Math.random = () => 0; }); // The shortest wait.
  await page.goto(home);
  const dusk = page.locator('#dusk');
  await expect(dusk).toBeHidden();
  await expect(dusk).toHaveAttribute('src', /watch-1\.webp$/, {timeout: 15000});
  await expect(dusk).toHaveCSS('opacity', '1');
  await expect(page.locator('#hero')).toHaveCSS('opacity', '1', {timeout: 5000});
  await flyTo(page, 5.3);
  await expect(dusk).toBeHidden();
});

test('a number key picks a mode and Enter plays it', async ({page}) => {
  await page.goto(home);
  await page.keyboard.press('4');
  await expect(page.locator('#plans .is-chosen')).toHaveAttribute('data-mode', 'operators');
  await expect(page.locator('#enter-game')).toHaveAttribute('href', '/index.html?play-mode=operators#play');
  await expect(page.locator('#open-rooms')).toHaveAttribute('href', '/index.html?entry=create&play-mode=operators');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/index\.html\?play-mode=operators#play$/);
  await expect(page.locator('#mode-operators')).toHaveAttribute('aria-pressed', 'true');
});

test('a card in the fan opens its mode', async ({page}) => {
  await page.goto(home);
  await flyTo(page, 6.98);
  await page.locator('#plans [data-mode=hunt]').click();
  await expect(page).toHaveURL(/\/room-305\/index\.html#hunt$/);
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
