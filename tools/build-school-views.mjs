// Works out what can be seen from every place of the school, so that the game
// does not draw what stands behind walls (school-views.js). Needs a graphics
// card, a browser and a running server; takes about half an hour a map, so run
// it only after the school itself has changed:
//   node tools/lan-server.js --rc07 --loopback
//   node tools/build-school-views.mjs http://127.0.0.1:4680 [solo|hunt] [try]
// `try` makes a fiftieth of the looks and writes nothing: is the tool itself fine?
import {writeFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';
import {build} from 'esbuild';
import {packViews, viewsFile} from '../school-views.js';

const origin = process.argv.slice(2).find(value => value.startsWith('http')) ?? 'http://127.0.0.1:4680';
const only = process.argv.slice(2).find(value => value === 'solo' || value === 'hunt');
const trial = process.argv.includes('try');
const started = Date.now();
const say = text => console.log(((Date.now() - started) / 1000).toFixed(0).padStart(4) + ' s  ' + text);
const {outputFiles: [{text: code}]} = await build({entryPoints: [fileURLToPath(new URL('school-views/page.js', import.meta.url))],
  bundle: true, format: 'iife', write: false});
const windows = process.platform === 'win32';
const browser = await chromium.launch({...(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : {channel: 'chromium'}),
  args: [windows ? '--use-angle=d3d11' : '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding']});

async function open(address) {
  const context = await browser.newContext({viewport: {width: 800, height: 400}});
  await context.addInitScript(() => localStorage.setItem('tapeSettings', JSON.stringify({quality: 'medium'})));
  await context.addInitScript(code);
  const page = await context.newPage();
  page.on('pageerror', error => say('page error: ' + error.message));
  page.on('crash', () => say('the page crashed'));
  await page.goto(origin + address);
  page.on('framenavigated', frame => say('the page went to ' + frame.url()));
  return page;
}
const stands = page => page.waitForFunction(() => schoolViews.stands, null, {timeout: 90_000});

// Rooms put up the same map without the local repairs of the solo Hunt.
async function roomKeys() {
  const page = await open('/index.html?entry=create');
  await page.locator('#create-room:enabled').click({timeout: 60_000});
  const invite = page.locator('#room-invite-code', {hasText: /[A-HJ-NP-Z2-9]{5}/});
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
  // Half an hour of work lives in this page: nothing may take it elsewhere.
  await page.route('**/*', route => route.request().isNavigationRequest() ? route.abort('aborted') : route.continue());
  const own = await page.evaluate(() => schoolViews.keys().length);
  const info = await page.evaluate(common => schoolViews.prepare({common}), common);
  say(`${mode}: ${info.things} things of ${own}, places on floors, above and in the street: ${info.kinds.join(', ')}; ${info.jobs} looks; always drawn: ${info.skipped.join(', ')}`);
  for (let next = 0; ;) {
    const {done, of, triangles} = await page.evaluate(() => schoolViews.work(5000));
    if (done / of >= next) { say(`${mode}: ${Math.round(done / of * 100)} %, ${Math.round(triangles / 1000)} thousand triangles a look`); next += .1; }
    if (done === of || trial && done > of / 50) break;
  }
  await page.evaluate(() => schoolViews.settle());
  // First the file: the checks below only tell how good it is.
  const {keys, places, geometry, row, bits} = await page.evaluate(() => schoolViews.result()), all = Buffer.from(bits, 'base64');
  places.forEach((place, i) => { [place.seen, place.shut] = [0, 1].map(k => new Uint8Array(all.subarray((i * 2 + k) * row, (i * 2 + k + 1) * row))); });
  places.sort((a, b) => a.kind - b.kind || a.z - b.z || a.x - b.x || a.low - b.low);
  const bytes = packViews(keys, places.map(({counts, ...place}) => place));
  const file = gzipSync(bytes, {level: 9}), name = viewsFile(geometry);
  if (!trial) await writeFile(new URL('../dist/room-305/' + name, import.meta.url), file);
  say(`${mode}: ${name}, ${(file.length / 1024).toFixed(0)} KB (${(bytes.length / 1024).toFixed(0)} KB unpacked), ` +
    `on average ${[0, 1].map(k => Math.round(places.reduce((sum, {counts}) => sum + counts[k], 0) / places.length)).join(' with open doors and ')} with shut ones of ${keys.length} things in reach`);
  let failed = false;
  for (const shut of [false, true]) {
    const report = await page.evaluate(({shut, amount}) => schoolViews.check(amount, 11, shut), {shut, amount: trial ? 20 : 300});
    say(`${mode}, doors ${shut ? 'shut' : 'open'}: ${report.clean} of ${report.looks} random looks lose nothing, ${report.pixels} pixels lost, at most ${report.worst[0]?.pixels ?? 0} of one thing`);
    failed ||= (report.worst[0]?.pixels ?? 0) > 200 || report.pixels / report.looks > 10;
    for (const {pixels, name, at, kind} of report.worst.slice(0, failed ? 14 : 4)) say(`   ${pixels} pixels of ${name} from ${at.join(' ')}${['', ' (in flight)', ' (outside)'][kind]}`);
  }
  await page.context().close();
  if (failed && !trial) process.exitCode = 1;
}

try {
  for (const mode of only ? [only] : ['hunt', 'solo']) await make(mode);
} finally {
  await browser.close();
}
