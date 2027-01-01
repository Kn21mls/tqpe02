// Uses the site the way a visitor does: title, Enter, loading, one Hunt to its
// end, another round, and a room's start button. Needs a running server:
//   node tools/lan-server.js --rc07 --loopback
//   node tools/check-round-browser.mjs http://127.0.0.1:4680
// CI has no graphics card. With --software the processor draws everything, a few
// frames a second, and the round clock slows down with it: there the check ends
// once the round has started. Play the whole round on a computer with a card.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const origin = process.argv.slice(2).find(value => value.startsWith('http')) ?? 'http://127.0.0.1:4680';
const software = process.argv.includes('--software');
const pictures = process.env.NIS_CHECK_PICTURES ?? 'test-results/round';
const minutes = 5, started = Date.now();
const say = text => console.log(((Date.now() - started) / 1000).toFixed(0).padStart(4) + ' s  ' + text);

await mkdir(pictures, {recursive: true});
const browser = await chromium.launch({channel: 'chromium',
  args: software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : [process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist']});
const problems = [];
async function open() {
  const context = await browser.newContext({viewport: {width: 1366, height: 650}, locale: 'ru-RU'});
  await context.addInitScript(quality => {
    localStorage.setItem('tapeSettings', JSON.stringify({quality}));
    localStorage.setItem('nisLanguage', 'ru');
  }, software ? 'potato' : 'low');
  const page = await context.newPage();
  page.on('pageerror', error => problems.push('error: ' + error.message));
  page.on('response', response => {
    if (response.url().startsWith(origin) && response.status() >= 400) problems.push(response.status() + ' ' + response.url());
  });
  return page;
}
const inView = async (page, locator) => {
  const box = await locator.boundingBox(), {width, height} = page.viewportSize();
  return Boolean(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height);
};

async function room() {
  const page = await open();
  await page.goto(origin + '/index.html?entry=create');
  await page.locator('#create-room:enabled').click({timeout: 60_000});
  const start = page.locator('#enter-lan');
  await start.waitFor({timeout: 60_000});
  assert.ok(await inView(page, start), 'the start button of a room is on the first screen');
  assert.match((await page.locator('#room-invite-code').textContent()).trim(), /^[A-HJ-NP-Z2-9]{5}$/);
  await page.screenshot({path: pictures + '/room.png'});
  await page.context().close();
  say('a room opens with its start button in view');
}

async function round() {
  const page = await open();
  try {
    await page.goto(origin + '/welcome.html');
    await page.locator('#enter-game').waitFor();
    assert.ok(await inView(page, page.locator('#enter-game')), 'Play is on the first screen');
    await page.waitForTimeout(1500);
    await page.keyboard.press('Enter');
    await page.waitForURL(/room-305\/index\.html#hunt$/, {timeout: 60_000});
    say('Enter on the title opens the Hunt');
    await page.evaluate(() => {
      window.loadingSeen = [];
      setInterval(() => {
        const part = /(\d+)%$/.exec(document.getElementById('resume')?.textContent ?? '');
        if (part && Number(part[1]) !== loadingSeen.at(-1)) loadingSeen.push(Number(part[1]));
      }, 40);
    });
    const tasks = page.locator('.hud-tasks');
    await tasks.waitFor({timeout: software ? 240_000 : 60_000});
    const seen = await page.evaluate(() => loadingSeen);
    assert.ok(seen.length && seen.every((value, i) => !i || value >= seen[i - 1]), 'the loading number only grows: ' + seen);
    await page.waitForFunction(() => /[↑↗→↘↓↙←↖] \d+ м/.test(document.querySelector('.hud-tasks')?.innerText ?? ''), null, {timeout: 60_000});
    assert.match(await tasks.innerText(), /0\/3/);
    say('the round starts, every panel has an arrow: ' + (await tasks.innerText()).replace(/\s+/g, ' '));
    await page.screenshot({path: pictures + '/start.png'});
    if (software) return;
    // Running on the spot is loud: the Hall Monitor comes, or the time runs out.
    const results = page.locator('.hud-results.is-on');
    await page.mouse.click(683, 300);
    while (!await results.count()) {
      assert.ok(Date.now() - started < minutes * 60_000, 'the round never ended');
      await page.keyboard.down('Shift');
      await page.keyboard.down('w');
      await page.waitForTimeout(900);
      await page.keyboard.up('w');
      await page.keyboard.up('Shift');
    }
    const text = (await results.innerText()).replace(/\s+/g, ' ');
    say('the round ends: ' + text);
    assert.match(text, /Ночь 1 из 5/);
    assert.ok((await results.locator('.hud-results-note').innerText()).length > 20, 'a reason and a tip');
    await page.waitForTimeout(700);
    await page.screenshot({path: pictures + '/end.png'});
    const again = results.getByRole('button').first();
    assert.ok(await inView(page, again));
    // The lost round also stood at 0: only a list drawn after this click counts.
    await page.evaluate(() => { for (const node of document.querySelectorAll('.hud-tasks')) node.dataset.old = '1'; });
    await again.click();
    await page.waitForFunction(() => /0\/\d/.test(document.querySelector('.hud-tasks:not([data-old])')?.innerText ?? '') &&
      !document.querySelector('.hud-results.is-on'), null, {timeout: 60_000});
    say('another round starts at once');
  } catch (error) {
    await page.screenshot({path: pictures + '/failed.png'}).catch(() => {});
    throw error;
  }
}

try {
  await room();
  await round();
  assert.deepEqual(problems, []);
  say('no page errors, no missing files');
} finally {
  await browser.close();
}
