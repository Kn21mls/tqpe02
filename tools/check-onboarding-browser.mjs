// Start npm run lan; node tools/check-onboarding-browser.mjs [local site]
import assert from 'node:assert/strict';
import {chromium, devices, expect} from '@playwright/test';

const site = new URL(process.argv[2] ?? 'http://127.0.0.1:4682/');
assert.ok(['localhost', '127.0.0.1'].includes(site.hostname), 'acceptance only uses local rooms');
const browser = await chromium.launch({
  executablePath: process.env.NIS_CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
});
const rooms = [];
const errors = [];
async function client(mobile = false) {
  const context = await browser.newContext({
    ...(mobile ? devices['Pixel 7 landscape'] : {viewport: {width: 1100, height: 750}}),
    deviceScaleFactor: 1, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await context.newPage();
  page.setDefaultTimeout(45_000);
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('tapeSettings', JSON.stringify({
    quality: 'low', effects: false, 'school-audio': false,
  })));
  return page;
}

try {
  const host = await client(), guest = await client(true), capability = await client();
  rooms.push(host, guest);

  await capability.route('**/room-service.json', r => r.fulfill({json: {
    protocol: 1, kind: 'online', socketURL: site.origin.replace(/^http/, 'ws') + '/socket',
    listingURL: '/local-capability-fixture', modes: ['hunt', 'seek', 'chaos'],
  }}));
  let advertised = 'legacy';
  await capability.route('**/local-capability-fixture?*', route => advertised === 'offline'
    ? route.fulfill({status: 503, json: {error:'unavailable'}})
    : route.fulfill({json: advertised === 'legacy' ? {rooms:[]} : {operators:1}}));
  await capability.goto(site.href);
  await capability.goto(new URL('/index.html?entry=create', capability.url()).href);
  const operators = capability.locator('.chip-mode[data-proxy=operators]');
  await operators.click();
  await expect(capability.locator('#room-status')).toContainText('версия не поддерживает');
  await expect(capability.locator('#create-room')).toBeDisabled();
  await expect(operators).toBeFocused();
  advertised = 'offline';
  // The client deliberately coalesces bursts of repeated probes.
  await new Promise(resolve => setTimeout(resolve, 2150));
  await operators.press('Enter');
  await expect(capability.locator('#room-status')).toContainText('Не удалось проверить');
  advertised = 'supported';
  await new Promise(resolve => setTimeout(resolve, 2150));
  await operators.press('Enter');
  await expect(capability.locator('#create-room')).toBeEnabled();
  await expect(capability.locator('#room-status')).toContainText('2–4');
  await capability.close();
  console.log('Capability fixture: legacy, HTTP failure, keyboard retry, supported, and stable focus.');

  await host.goto(site.href);
  await host.goto(new URL('/index.html#play', host.url()).href);
  await expect(host.locator('#screen-play .cam')).toHaveCount(5);
  await expect(host.locator('#screen-play')).not.toContainText(/Выживание|Побег из школы/);
  await host.locator('#mode-free').focus();
  await host.keyboard.press('ArrowLeft');
  await expect(host.locator('#mode-operators')).toBeFocused();
  await host.locator('#mode-hunt').click();
  await expect(host.locator('#start-solo')).toBeVisible();
  await expect(host.locator('#start-room')).toBeVisible();
  await host.locator('#start-room').click();
  await host.locator('#room-tab-create').focus();
  await host.keyboard.press('ArrowRight');
  await expect(host.locator('#room-tab-join')).toBeFocused();
  await expect(host.locator('#room-pane-join')).toBeVisible();
  await host.keyboard.press('Home');
  await expect(host.locator('#room-tab-create')).toBeFocused();
  await expect(host.locator('#room-pane-join')).toBeHidden();
  await host.locator('.chip-mode[data-proxy=operators]').click();
  await host.locator('#create-room').click();
  const hostCode = host.locator('#school-room-code');
  await expect(hostCode).toHaveText(/^[A-HJ-NP-Z2-9]{5}$/, {timeout: 45_000});
  const code = (await hostCode.textContent()).trim();
  await hostCode.click();
  assert.equal(await host.evaluate(() => navigator.clipboard.readText()), code);
  const invite = new URL(site);
  invite.searchParams.set('room', code);

  await guest.goto(new URL('/index.html?entry=join', site).href);
  await guest.locator('#menu-settings').tap();
  await guest.locator('#game-language').selectOption('en');
  await guest.locator('dialog[open]').evaluate(dialog => dialog.close());
  await guest.goto(new URL('/index.html?entry=join', guest.url()).href);
  await expect(guest.locator('#room-pane-join')).toBeVisible();
  const field = guest.locator('#room-code');
  await field.fill('A1');
  await guest.locator('#join-room-submit').tap();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(guest.locator('#room-status')).toContainText('Enter 10 characters');
  await field.evaluate((input, invitation) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', invitation);
    input.dispatchEvent(new ClipboardEvent('paste', {clipboardData, bubbles: true, cancelable: true}));
  }, invite.href);
  await expect(field).toHaveValue(code);
  assert.equal(await field.getAttribute('aria-invalid'), null);
  await guest.locator('#join-room-submit').tap();
  await expect(guest.locator('#school-room-code')).toHaveText(code, {timeout: 45_000});
  await expect(guest.locator('#school-room-mode')).toHaveText('Operators · Beta');
  const invited = await client();
  await invited.goto(invite.href);
  await expect(invited.locator('#room-pane-join')).toBeVisible();
  await expect(invited.locator('#room-code')).toHaveValue(code);
  await expect(invited.locator('#room-status')).toContainText('Код из приглашения');
  await invited.close();
  const start = host.locator('#school-room-start');
  await expect(start).toBeEnabled({timeout: 30_000});
  await start.click();
  await expect(host.locator('#school-room')).toHaveAttribute('data-phase', 'round', {timeout: 45_000});
  await expect(guest.locator('#school-room')).toHaveAttribute('data-phase', 'round', {timeout: 45_000});
  await Promise.all([host, guest].map(player =>
    expect(player.locator('#tour.live-view #operators-hud')).toBeVisible({timeout: 60_000})));
  console.log('Real LAN: desktop and touch-emulated clients copied the code, joined from the menu and started Operators in RU/EN.');
  assert.deepEqual(errors, []);
} finally {
  for (const page of rooms) {
    const pause = page.locator('#game-menu');
    if (await pause.isVisible().catch(() => false)) {
      await pause.click({timeout: 1500}).catch(() => {});
      await page.locator('.pause-menu #leave').click({timeout: 1500}).catch(() => {});
    }
  }
  await browser.close();
}
