import {test, expect} from '@playwright/test';
import {openMenu} from './menu-helpers.js';

const url = new URL('/?debug=1#play', process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080');
const staged = process.env.NIS_TEST_PUSH_PULL === '1' && ['localhost', '127.0.0.1'].includes(url.hostname);
const mapHash = 'd61c2ff1fe8ce791fad3e165a74e39bf0a0a3c1cb1df8f81c4e3c0f63e8d0e66';
const start = [64.10813, 5.22009765625, 29.73395];
const yaw = -.7856880109274352, pitch = -.533908911619223;
const aim = [start[0] - Math.sin(yaw) * Math.cos(pitch),
  start[1] + Math.sin(pitch), start[2] - Math.cos(yaw) * Math.cos(pitch)];
const fixture = [65.3046875, 4, 28.5380859375];
const away = [Math.sin(yaw), Math.cos(yaw)];
const right = [Math.cos(yaw), -Math.sin(yaw)];
const displacement = (before, after, unit) =>
  (after[0] - before[0]) * unit[0] + (after[2] - before[2]) * unit[1];

async function enter(page, touch) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('tapeSettings', JSON.stringify({quality: 'potato', effects: false})));
  await page.goto(url.href);
  const map = await page.evaluate(() => fetch('/school-map.json').then(r => r.json()));
  expect(map.geometry.sha256, 'update staged pose when the authored map changes').toBe(mapHash);
  await openMenu(page, 'menu-play');
  const button = page.locator('#start-solo');
  await (touch ? button.tap() : button.click());
  await page.waitForSelector('#tour.live-view');
  await page.waitForFunction(() => window.__nisDebug?.()?.cells > 0, null, {timeout: 120000});
  if (!touch) {
    await page.locator('#viewport canvas').click({position: {x: 40, y: 80}});
    await page.waitForFunction(() => document.pointerLockElement?.tagName === 'CANVAS');
  }
  const index = await page.evaluate(({start, aim, fixture}) => {
    window.nisFurnitureAim(start, aim);
    const {aimed, entries} = window.nisFurniture();
    const prop = entries[aimed];
    return prop?.name === 'leather_red' && prop.parts === 10 &&
      Math.hypot(prop.centre.x - fixture[0], prop.centre.y - fixture[1], prop.centre.z - fixture[2]) < .01 ? aimed : -1;
  }, {start, aim, fixture});
  expect(index, 'actual ten-part authored sofa from the validated pose').toBeGreaterThanOrEqual(0);
  if (!touch) {
    // Headless pointer lock can emit a delayed recenter. After it settles, restore
    // only the fixture position/aim; the assertion path uses real mouse/keys.
    await page.waitForTimeout(1600);
    await page.evaluate(({start, aim}) => window.nisFurnitureAim(start, aim), {start, aim});
  }
  const body = () => page.evaluate(i => window.nisFurniture().entries[i].visual?.position.toArray() ?? null, index);
  const angle = () => page.evaluate(i => window.nisFurniture().entries[i].visual.rotation.y, index);
  return {body, angle, errors};
}

async function assertMotion(body, previous, unit) {
  await expect.poll(async () => {
    const now = await body();
    return now ? displacement(previous, now, unit) : 0;
  }, {timeout: 25000, intervals: [100, 200, 350]}).toBeGreaterThan(.08);
  expect(Math.abs((await body())[1] - previous[1])).toBeLessThan(.12);
}

test('Push & Pull 2.0 uses a surface grip and ordinary desktop controls on the authored sofa', async ({page}, testInfo) => {
  test.skip(!staged || testInfo.project.name !== 'chromium', 'opt-in real-map local browser test');
  test.setTimeout(220000);
  const {body, angle, errors} = await enter(page, false);
  try {
    await page.mouse.down();
    await expect(page.locator('#held-prop')).toBeVisible();
    const anchor = await page.evaluate(() => window.nisGripContact?.());
    expect(anchor?.local?.length, 'actual collider-local grip target').toBe(3);
    expect(anchor.local.every(Number.isFinite)).toBe(true);
    const before = await body();
    await page.waitForTimeout(700);
    const idle = await body();
    expect(Math.hypot(idle[0] - before[0], idle[2] - before[2])).toBeLessThan(.035);
    await page.keyboard.down('KeyS');
    await assertMotion(body, idle, away);
    await page.keyboard.up('KeyS');
    expect((await page.evaluate(() => window.nisGripContact?.()))?.local).toEqual(anchor.local);
    const facing = await angle();
    await page.keyboard.press('r');
    await expect.poll(angle).toBeGreaterThan(facing + .36);
    await page.waitForTimeout(900);
    await page.keyboard.press('Shift+KeyR');
    await expect.poll(angle).toBeLessThan(facing + .17);
    await page.waitForTimeout(550);
    expect((await page.evaluate(() => window.nisGripContact()))?.local).toEqual(anchor.local);
    const pulled = await body();
    await page.keyboard.down('KeyD');
    await assertMotion(body, pulled, right);
    await page.keyboard.up('KeyD');
    await page.mouse.up();
    await expect(page.locator('#held-prop')).toBeHidden();
    expect(await page.evaluate(() => window.nisGripContact?.() ?? null)).toBeNull();
    expect(errors).toEqual([]);
  } finally {
    await page.keyboard.up('KeyS');
    await page.keyboard.up('KeyD');
    await page.mouse.up();
  }
});

test('Push & Pull 2.0 holds the contextual touch button while using the left stick', async ({page, context}, testInfo) => {
  test.skip(!staged || testInfo.project.name !== 'mobile-chrome', 'opt-in Chromium mobile emulation with genuine two-finger input');
  test.setTimeout(220000);
  const {body, angle, errors} = await enter(page, true);
  const grip = page.locator('#use-door'), stick = page.locator('#joystick');
  await expect(grip).toBeVisible();
  await expect(stick).toBeVisible();
  const [g, s] = await Promise.all([grip.boundingBox(), stick.boundingBox()]);
  const hand = {id: 1, x: g.x + g.width / 2, y: g.y + g.height / 2};
  const thumb = {id: 2, x: s.x + s.width / 2, y: s.y + s.height * .78};
  const session = await context.newCDPSession(page);
  const send = (type, ...touchPoints) => session.send('Input.dispatchTouchEvent', {type, touchPoints});
  try {
    await send('touchStart', hand);
    await expect(page.locator('#held-prop')).toBeVisible();
    const before = await body();
    await send('touchStart', hand, thumb);
    await assertMotion(body, before, away);
    const turn = page.locator('#item-use');
    await expect(turn).toHaveText('Повернуть');
    const box = await turn.boundingBox();
    const facing = await angle();
    await send('touchMove', hand, {...thumb, y: s.y + s.height / 2});
    await send('touchStart', hand, {...thumb, y: s.y + s.height / 2},
      {id:3, x:box.x + box.width / 2, y:box.y + box.height / 2});
    await expect.poll(angle).toBeGreaterThan(facing + .26);
    await expect(grip).toBeVisible();
    await send('touchCancel');
    await expect(page.locator('#held-prop')).toBeHidden();
    expect(await page.evaluate(() => window.nisGripContact?.() ?? null)).toBeNull();
    expect(errors).toEqual([]);
  } finally {
    await send('touchCancel').catch(() => {});
    await session.detach();
  }
});
