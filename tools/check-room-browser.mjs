// Install these tools outside the game bundle:
// npm install --prefix /tmp/nis-room-qa playwright@1.62.1 jsqr@1.4.0 pngjs@5.0.0
// /tmp/nis-room-qa/node_modules/.bin/playwright install chromium
// NODE_PATH=/tmp/nis-room-qa/node_modules node tools/check-room-browser.mjs http://127.0.0.1:4691 ws://127.0.0.1:4692
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {hudCopy} from '../hud-copy.js';

const require = createRequire(import.meta.url);
const {chromium, devices} = require('playwright');
const jsQR = require('jsqr');
const {PNG} = require('pngjs');
const [site = 'http://127.0.0.1:4691', socketOrigin] = process.argv.slice(2);

const browser = await chromium.launch({
  executablePath: process.env.NIS_CHROMIUM_PATH,
  args: ['--enable-unsafe-swiftshader', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
});
const pages = [];

try {
  const desktop = await browser.newContext({viewport: {width: 850, height: 600}});
  const phone = await browser.newContext({...devices['Pixel 7'], deviceScaleFactor: 1});
  const [host, guest] = await Promise.all([desktop.newPage(), phone.newPage()]);
  pages.push(host, guest);
  const errors = [];
  const sockets = new Map();
  for (const page of [host, guest]) {
    const connections = [];
    sockets.set(page, connections);
    page.on('websocket', socket => connections.push(new URL(socket.url()).origin));
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(60_000);
    await page.addInitScript(skipDraws => {
      localStorage.setItem('tapeSettings', JSON.stringify({quality: 'low', effects: false, 'school-audio': false}));
      if (!skipDraws) return;
      for (const Context of [WebGLRenderingContext, WebGL2RenderingContext]) {
        for (const method of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
          if (Context.prototype[method]) Context.prototype[method] = () => {};
        }
      }
    }, process.env.NIS_SMOKE_SKIP_DRAWS === '1');
  }

  await host.goto(new URL('/#play', site).href);
  await host.locator('#mode-hunt').click();
  await host.locator('#room-capacity').selectOption('8');
  await host.locator('#room-public').check();
  await host.locator('#create-room').click();
  const invite = host.locator('#room-invite-link');
  await invite.waitFor();
  const href = await invite.getAttribute('href');
  const code = await host.locator('#room-invite-code').textContent();
  assert.match(code, /^[A-HJ-NP-Z2-9]{5}$/);
  assert.equal(new URL(href).searchParams.get('room'), code);

  const qr = host.locator('#room-qr[src]');
  await qr.waitFor();
  await qr.waitFor();
  await qr.evaluate(image => image.decode());
  const png = PNG.sync.read(await qr.screenshot());
  const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  assert.equal(decoded?.data, href, 'The rendered QR must decode to the exact advertised invite');
  console.log('The host created a Hunt room. Its QR, displayed code and invite link agree.');

  // Discover the public room, then check the other two invitations independently.
  await guest.goto(new URL('/#play', href).href);
  await guest.locator('#mode-hunt').tap();
  await guest.locator('#show-rooms').tap();
  await guest.getByRole('button', {name: code + ' · 1/8', exact: true}).waitFor();
  await guest.locator('#quick-room').tap();
  await guest.locator('#room-invite-link').waitFor();
  await guest.locator('#cancel-room').tap();

  // First join by typing a code, without visiting an invite URL.
  await guest.goto(new URL('/#play', href).href);
  await guest.selectOption('#game-language', 'en');
  await guest.locator('#room-code').fill(code.toLowerCase());
  await guest.locator('#join-room-submit').tap();
  await guest.locator('#room-invite-link').waitFor();
  assert.equal(await guest.locator('#room-invite-code').textContent(), code);
  await host.waitForFunction(() => !document.getElementById('enter-lan').disabled);
  await guest.locator('#cancel-room').tap();
  await host.waitForFunction(() => document.getElementById('enter-lan').disabled);

  // Then follow the actual decoded QR with no rewriting of scheme, host, port or code.
  await guest.goto(decoded.data);
  await guest.waitForFunction(expected => document.getElementById('room-code').value === expected, code);
  await guest.locator('#join-room-submit').tap();
  await guest.locator('#room-invite-link').waitFor();
  assert.equal(await guest.locator('#room-invite-link').getAttribute('href'), href);
  assert.ok(await guest.locator('#enter-lan').isHidden(), 'Only the room owner may launch the round');
  console.log('The guest joined by manually entering the code, left, then rejoined from the QR.');

  await host.locator('#enter-lan').click();
  await Promise.all([
    host.locator('#tour.live-view .hud[data-mode="hunt"][data-role="monitor"]').waitFor(),
    guest.locator('#tour.live-view .hud[data-mode="hunt"][data-role="student"]').waitFor(),
    host.getByText(hudCopy.ru.phases.round, {exact: true}).waitFor(),
    guest.getByText(hudCopy.en.phases.round, {exact: true}).waitFor(),
    guest.locator('#joystick').waitFor(),
  ]);
  assert.equal(await guest.locator('.hud-tasks li').count(), 3);
  assert.equal(await host.locator('.hud-tasks li').count(), 0);
  for (const connections of sockets.values()) {
    assert.ok(connections.length, 'Each player must open a real WebSocket connection');
    if (socketOrigin) assert.deepEqual([...new Set(connections)], [new URL(socketOrigin).origin]);
  }
  await host.locator('#game-menu').click();
  await host.locator('.pause-menu #leave').click();
  await guest.locator('.hud-results.is-on').waitFor();
  assert.match(await guest.locator('.hud-results h2').textContent(), /interrupted/i);
  await guest.locator('.hud-results-actions .ghost').tap();
  await guest.locator('#game-lobby').waitFor();
  assert.deepEqual(errors, []);
  console.log('Desktop and touch-emulated Chromium played on the expected transport and returned to the lobby.');
} catch (error) {
  for (const page of pages) {
    const state = await page.evaluate(() => ({
      view: location.hash,
      room: document.getElementById('room-status')?.textContent,
      role: document.querySelector('.hud')?.dataset.role,
      phase: document.querySelector('.hud-phase-name')?.textContent,
      results: document.querySelector('.hud-results.is-on h2')?.textContent,
    })).catch(() => null);
    console.error(state);
  }
  throw error;
} finally {
  await browser.close();
}
