// User-facing Web export smoke, not a headless GDScript fixture.
// Start a local HTTP server for an exported package first (see ENGINE.md).
import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from 'playwright';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:4690/');
assert.ok(['127.0.0.1', 'localhost'].includes(origin.hostname), 'Only loopback previews');
assert.equal(origin.protocol, 'http:');
assert.equal(origin.pathname, '/');
const out = resolve(process.argv[3] ?? 'build/godot/web-smoke');
await mkdir(out, {recursive:true});
const bootOnly = process.argv.includes('--boot-only');
const errors = [], warnings = [], engineNotes = [], assets = new Map();
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_EXECUTABLE ? {executablePath:process.env.CHROMIUM_EXECUTABLE} : {}),
  args: ['--enable-unsafe-swiftshader','--enable-gpu','--ignore-gpu-blocklist','--disable-dev-shm-usage',
    ...(process.env.NIS_WEB_SOFTWARE ? ['--use-gl=angle','--use-angle=swiftshader'] : [])],
});
const page = await browser.newPage({viewport:{width:1280,height:720},deviceScaleFactor:1});
let bootMs = null, freeMs = null, locked = false, resumed = false, returned = false, compared = false;
page.on('pageerror', error => errors.push(String(error)));
page.on('console', value => {
  if (value.type() === 'error' || /(?:SCRIPT|SHADER) ERROR:|WebGL context lost/.test(value.text()))
    errors.push(value.text());
  if (value.type() === 'warning') warnings.push(value.text());
  if (/Godot Engine|OpenGL API|WebGL API|Renderer/.test(value.text())) engineNotes.push(value.text());
});
page.on('response', response => {
  const url = new URL(response.url());
  if (url.origin === origin.origin) assets.set(url.pathname, {
    status: response.status(), type: response.headers()['content-type'],
  });
});
await page.addInitScript(() => {
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function(name, ...args) {
    const ctx = get.call(this,name,...args);
    if (name === 'webgl2' && ctx) window.qaWebGL = ctx;
    return ctx;
  };
  window.qaFrameTimes = [];
  let last;
  requestAnimationFrame(function track(t) {
    if (last != null) window.qaFrameTimes.push(t-last);
    last = t;
    requestAnimationFrame(track);
  });
});
const capture = (name) => page.screenshot({path:resolve(out, name), timeout:25000});
const waitForLock = (timeout) => page.waitForFunction(
  () => document.pointerLockElement === document.querySelector('canvas'), {}, {timeout});
try {
  const start = performance.now();
  const response = await page.goto(origin.href, {waitUntil:'domcontentloaded',timeout:90000});
  assert.ok(response?.ok(), 'HTML shell available');
  await page.locator('#status').waitFor({state:'detached',timeout:90000});
  bootMs = Math.round(performance.now()-start);
  await page.locator('canvas').waitFor({state:'visible'});
  await page.waitForFunction(() => !!window.qaWebGL, {}, {timeout:20000});
  await page.waitForTimeout(700);
  assert.equal(assets.get('/index.wasm')?.status, 200);
  assert.match(assets.get('/index.wasm')?.type ?? '', /^application\/wasm\b/);
  assert.equal(assets.get('/index.pck')?.status, 200);
  await capture('01-menu.png');

  if (!bootOnly) {
    const freeStart = performance.now();
    await page.mouse.click(260,505);  // Living School, Play (default Free Play)
    // The game sets this only after collision tiles and the spawn are ready.
    // Pointer lock is not gameplay readiness: the click may capture before loading.
    await page.locator('canvas[data-nis-ready="true"]').waitFor({state:'visible',timeout:90000});
    freeMs = Math.round(performance.now()-freeStart);
    if (!await page.evaluate(() => !!document.pointerLockElement)) await page.mouse.click(640,350);
    await waitForLock(12000);
    locked = true;
    await page.waitForTimeout(400);
    const before = await capture('02-entered-free.png');
    await page.evaluate(() => window.qaFrameTimes.length=0);
    await page.keyboard.down('w'); await page.waitForTimeout(1900); await page.keyboard.up('w');
    await page.keyboard.down('d'); await page.waitForTimeout(1100); await page.keyboard.up('d');
    await page.waitForTimeout(400);
    await page.evaluate(() => window.qaWalkFrames = [...window.qaFrameTimes]);
    const after = await capture('03-walk.png');
    compared = !before.equals(after);
    assert.ok(compared, 'walk changed the rendered frame');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.pointerLockElement, {}, {timeout:8000});
    await page.waitForTimeout(250); // allow the next UI frame after browser releases lock
    await capture('04-esc.png');
    await page.mouse.click(260,238);  // Resume in pause menu
    await waitForLock(12000);
    resumed = true;
    await page.waitForTimeout(800); // the normal post-capture guard
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.pointerLockElement, {}, {timeout:8000});
    await page.waitForTimeout(250);
    await page.mouse.click(260,352);  // Main menu
    await page.locator('canvas[data-nis-ready="true"]').waitFor({state:'detached',timeout:8000});
    returned = true;
    await capture('05-menu-returned.png');
  }
  assert.deepEqual(errors, [], 'No engine or browser errors');
} catch (error) {
  await capture('failure.png').catch(() => {});
  process.exitCode = 1;
  errors.push(String(error));
} finally {
  const perf = await page.evaluate(() => {
    const delta = window.qaWalkFrames ?? [];
    const sorted = [...delta].sort((a,b)=>a-b);
    const gl = window.qaWebGL;
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return {
      frames:delta.length,
      fps:delta.length ? 1000*delta.length/delta.reduce((a,b)=>a+b,0) : null,
      p95:sorted[Math.floor(sorted.length*.95)] ?? null,
      p99:sorted[Math.floor(sorted.length*.99)] ?? null,
      webglRenderer:ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null,
      drawingBuffer:gl ? [gl.drawingBufferWidth, gl.drawingBufferHeight] : null,
      resourcesTransferred:performance.getEntriesByType('resource')
        .reduce((sum, item) => sum+item.transferSize,0),
    };
  }).catch(() => null);
  const report = {bootOnly, bootMs, freeMs, locked, resumed, returned, frameChanged:compared,
    perf, assets:Object.fromEntries(assets), engineNotes, errors, warnings};
  await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
  await browser.close();
}
