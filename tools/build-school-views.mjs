// Works out what can be seen from every place of the school, so that the game
// does not draw what stands behind walls (school-views.js). Needs a graphics
// card, a browser and a running server; takes about a quarter of an hour a map,
// so run it only after the school itself has changed:
//   node tools/lan-server.js --rc07 --loopback
//   node tools/build-school-views.mjs http://127.0.0.1:4680 [solo|hunt]
import {writeFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';
import {build} from 'esbuild';
import {packViews, viewsFile} from '../school-views.js';

const origin = process.argv.slice(2).find(value => value.startsWith('http')) ?? 'http://127.0.0.1:4680';
const only = process.argv.slice(2).find(value => value === 'solo' || value === 'hunt');
const started = Date.now();
const say = text => console.log(((Date.now() - started) / 1000).toFixed(0).padStart(4) + ' s  ' + text);
const {outputFiles: [{text: code}]} = await build({entryPoints: [fileURLToPath(new URL('school-views/page.js', import.meta.url))],
  bundle: true, format: 'iife', write: false});
const browser = await chromium.launch({channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu']});

async function open(address) {
  const context = await browser.newContext({viewport: {width: 800, height: 400}});
  await context.addInitScript(() => localStorage.setItem('tapeSettings', JSON.stringify({quality: 'medium'})));
  await context.addInitScript(code);
  const page = await context.newPage();
  page.on('pageerror', error => say('page error: ' + error.message));
  await page.goto(origin + address);
  return page;
}
const stands = page => page.waitForFunction(() => schoolViews.stands, null, {timeout: 90_000});

// Rooms put up the same map without the local repairs of the solo Hunt.
async function roomKeys() {
  const page = await open('/index.html?entry=create');
  await page.locator('#create-room:enabled').click({timeout: 60_000});
  const invite = page.locator('#room-invite-code', {hasText: /[A-F\d]{10}/});
  const code = (await invite.textContent({timeout: 30_000})).trim();
  // A round needs two.
  const guest = await open('/index.html?entry=join');
  await guest.locator('#room-code').fill(code);
  await guest.locator('#join-room-submit:enabled').click();
  await page.locator('#enter-lan:enabled').click({timeout: 60_000});
  await stands(page);
  const keys = await page.evaluate(() => schoolViews.keys());
  say('room: ' + keys.length + ' things');
  await page.context().close();
  await guest.context().close();
  return keys;
}

async function make(mode) {
  const common = mode === 'hunt' ? await roomKeys() : undefined;
  const page = await open('/room-305/index.html#' + mode);
  await stands(page);
  await page.waitForFunction(mode => performance.getEntriesByName(mode === 'solo' ? 'nis-start:complete' : 'solo:ready').length, mode, {timeout: 90_000});
  const own = await page.evaluate(() => schoolViews.keys().length);
  const info = await page.evaluate(common => schoolViews.prepare({common}), common);
  say(`${mode}: ${info.things} things of ${own}, ${info.places} places, always drawn: ${info.skipped.join(', ')}`);
  for (let next = 0; ;) {
    const {done, of} = await page.evaluate(() => schoolViews.work(5000));
    if (done / of >= next) { say(`${mode}: ${Math.round(done / of * 100)} %`); next += .1; }
    if (done === of) break;
  }
  await page.evaluate(() => schoolViews.settle());
  const report = await page.evaluate(() => schoolViews.check(400, 11));
  say(`${mode}: ${report.clean} of ${report.looks} random looks lose nothing, ${report.pixels} pixels lost, at most ${report.worst[0]?.pixels ?? 0} of one thing`);
  const {keys, places, geometry} = await page.evaluate(() => schoolViews.result());
  await page.context().close();
  places.sort((a, b) => a.z - b.z || a.x - b.x || a.low - b.low);
  const row = Math.ceil(keys.length / 8);
  const bytes = packViews(keys, places.map(({list, ...place}) => {
    const seen = new Uint8Array(row);
    for (const index of list) seen[index >> 3] |= 1 << (index & 7);
    return {...place, seen};
  }));
  const file = gzipSync(bytes, {level: 9}), name = viewsFile(geometry);
  await writeFile(new URL('../dist/room-305/' + name, import.meta.url), file);
  say(`${mode}: ${name}, ${(file.length / 1024).toFixed(0)} KB (${(bytes.length / 1024).toFixed(0)} KB unpacked), ` +
    `on average ${Math.round(places.reduce((sum, {list}) => sum + list.length, 0) / places.length)} of ${keys.length} things in reach`);
  if ((report.worst[0]?.pixels ?? 0) > 200 || report.pixels / report.looks > 10) {
    say(`${mode}: too much is lost, look into it: ` + JSON.stringify(report.worst));
    process.exitCode = 1;
  }
}

try {
  for (const mode of only ? [only] : ['hunt', 'solo']) await make(mode);
} finally {
  await browser.close();
}
