import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';

const url = process.argv[2] ?? 'http://127.0.0.1:4689';
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
try {
  const [a, b] = await Promise.all([
    browser.newPage({viewport:{width:900, height:700}}),
    browser.newPage({viewport:{width:390, height:780}, hasTouch:true, isMobile:true}),
  ]);
  const errors = [];
  for (const page of [a,b]) page.on('pageerror', error => errors.push(error.message));
  await Promise.all([a.goto(url), b.goto(url)]);
  await a.locator('#create').click();
  await a.waitForFunction(() => /^[A-HJ-NP-Z2-9]{5}$/.test(document.querySelector('#invite').textContent));
  await b.locator('#code').fill(await a.locator('#invite').textContent());
  await b.locator('#join').tap();
  await a.locator('#start').click();
  await a.locator('#record').click();
  await a.keyboard.press('ArrowUp');
  await b.locator('[data-motion=down]').tap();
  await a.waitForFunction(() => document.querySelector('#status').textContent.includes('REC'));
  await new Promise(resolve => setTimeout(resolve,650));
  await a.locator('#offer').click();
  await b.locator('#accept').tap();
  await b.locator('#record').tap();
  await new Promise(resolve => setTimeout(resolve,650));
  await b.locator('#stop').tap();
  await a.locator('#review').click();
  await a.locator('#clip-1').click();
  for (const page of [a,b]) {
    await page.waitForFunction(() => document.querySelector('#replay').textContent.includes('VHS #1'));
    assert.match(await page.locator('#clip-1').textContent(), /score \/ очки 50/);
    assert.match(await page.locator('#replay').textContent(), /anomaly/);
    assert.equal(await page.locator('#clip-2').count(),1);
  }
  assert.deepEqual(errors,[]);
  console.log('Two isolated Chromium pages: create/join, movement, timed event capture, camera handoff, second recording, shared replay on desktop and touch emulation.');
} finally {
  await browser.close();
}
