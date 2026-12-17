// User-facing Web export smoke, not a headless GDScript fixture.
// Start a local HTTP server for an exported package first (see ENGINE.md).
import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {chromium} from 'playwright';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:4690/');
assert.ok(['127.0.0.1', 'localhost'].includes(origin.hostname), 'Only loopback previews');
assert.equal(origin.protocol, 'http:');
assert.equal(origin.pathname, '/');
const out = resolve(process.argv[3] ?? 'build/godot/web-smoke');
await mkdir(out, {recursive:true});
const bootOnly = process.argv.includes('--boot-only');
const fixedResolution = process.argv.includes('--fixed-resolution');
const warmReload = process.argv.includes('--warm-reload');
const rejectSoloOnce = process.argv.includes('--reject-solo-once');
const entryOnly = process.argv.includes('--entry-only');
const deferredPattern = process.env.NIS_WEB_EXPECT_DEFERRED ? new RegExp(process.env.NIS_WEB_EXPECT_DEFERRED) : null;
const logStep = value => { if (process.env.NIS_WEB_QA_TRACE) console.error('[web-qa]',value); };
const errors = [], expectedErrors = [], failedRequests = [], warnings = [], engineNotes = [], assets = new Map(), requests = new Map(), phases = {};
// QA-only instrumentation; no engine runtime/debug commands. This is total
// Chromium process RSS swept under the Playwright process, not unique/peak GPU
// memory (shared mappings may be counted more than once).
function systemNumber(command, args) {
  try { return +execFileSync(command,args,{encoding:'utf8',timeout:1000}).trim() || null; }
  catch { return null; }
}
const clkTck = process.platform === 'linux' && systemNumber('getconf',['CLK_TCK']);
const pageBytes = process.platform === 'linux' && systemNumber('getconf',['PAGESIZE']);
const stats = {available:!!(clkTck&&pageBytes), sampleCount:0, peakRssBytes:0, cpuSeconds:0, walkPeakRssBytes:0, walkCpuSeconds:0};
let walkStarted = false, sampledTasks = new Map(), sampling = false;
async function sampleTree() {
  if (sampling || !stats.available) return;
  sampling = true;
  try {
    const seen = new Set(), next = [process.pid], current = new Map();
    let rss = 0;
    while (next.length && seen.size < 256) {
      const pid = next.shift();
      if (!pid || seen.has(pid)) continue;
      seen.add(pid);
      const children = await readFile(`/proc/${pid}/task/${pid}/children`,'utf8').catch(()=>'');
      next.push(...children.trim().split(/\s+/).map(Number).filter(Boolean));
      if (pid === process.pid) continue;
      const row = await readFile(`/proc/${pid}/stat`,'utf8').catch(()=>null);
      if (!row) continue;
      const f = row.slice(row.lastIndexOf(')')+2).trim().split(/\s+/);
      const ticks = Number(f[11])+Number(f[12]), procKey = `${pid}:${f[19]}`;
      rss += Math.max(0, Number(f[21])) * pageBytes;
      current.set(procKey,ticks);
      if (sampledTasks.has(procKey) && ticks >= sampledTasks.get(procKey)) {
        const cpu = (ticks-sampledTasks.get(procKey))/clkTck;
        stats.cpuSeconds += cpu;
        if (walkStarted) stats.walkCpuSeconds += cpu;
      }
    }
    if (current.size) {
      stats.sampleCount++;
      stats.peakRssBytes = Math.max(stats.peakRssBytes,rss);
      if (walkStarted) stats.walkPeakRssBytes = Math.max(stats.walkPeakRssBytes,rss);
    }
    sampledTasks = current;
  } finally { sampling = false; }
}
const interval = setInterval(()=>sampleTree().catch(()=>{}),500).unref();

const browser = await chromium.launch({
  ...(process.env.CHROMIUM_EXECUTABLE ? {executablePath:process.env.CHROMIUM_EXECUTABLE} : {}),
  args: ['--enable-unsafe-swiftshader','--enable-gpu','--ignore-gpu-blocklist','--disable-dev-shm-usage',
    ...(process.env.NIS_WEB_SOFTWARE ? ['--use-gl=angle','--use-angle=swiftshader'] : [])],
});
const page = await browser.newPage({viewport:{width:1280,height:720},deviceScaleFactor:1});
let walkFrameDiff = null, warmMs = null, rejectedRetry = false, bootMs = null, freeMs = null, locked = false, resumed = false, returned = false, compared = false;
page.on('pageerror', error => {errors.push(String(error));logStep(String(error));});
page.on('console', value => {
  if (value.type() === 'error' || /(?:SCRIPT|SHADER) ERROR:|WebGL context lost/.test(value.text()))
    {errors.push(value.text());logStep(value.text());}
  if (value.type() === 'warning') warnings.push(value.text());
  if (/Godot Engine|OpenGL API|WebGL API|Renderer/.test(value.text())) engineNotes.push(value.text());
});
page.on('request', request => {
  const url = new URL(request.url());
  if (url.origin === origin.origin) requests.set(url.pathname, (requests.get(url.pathname) ?? 0) + 1);
});
page.on('requestfailed', request => {
  const url = new URL(request.url());
  failedRequests.push({path:url.pathname, loopback:url.origin===origin.origin, error:request.failure()?.errorText});
});
page.on('response', response => {
  const url = new URL(response.url());
  if (url.origin === origin.origin) assets.set(url.pathname, {
    status: response.status(), type: response.headers()['content-type'],
  });
});
await page.addInitScript(software => {
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function(name, ...args) {
    if(software && name==='webgl2')args[0]={...args[0],preserveDrawingBuffer:true};
    const ctx = get.call(this,name,...args);
    if (name === 'webgl2' && ctx) window.qaWebGL = ctx;
    return ctx;
  };
  performance.setResourceTimingBufferSize(4096);
  window.qaFrameTimes = [];
  let last;
  requestAnimationFrame(function track(t) {
    if (last != null) window.qaFrameTimes.push(t-last);
    last = t;
    requestAnimationFrame(track);
  });
}, !!process.env.NIS_WEB_SOFTWARE);
const capture = async (name) => {
  if(!process.env.NIS_WEB_SOFTWARE)return page.screenshot({path:resolve(out,name),timeout:25000});
  // Avoid waiting for compositor quiescence on a CPU-only WebGL runner.
  const encoded=await page.evaluate(()=>window.qaWebGL.canvas.toDataURL('image/png').split(',')[1]);
  const bytes=Buffer.from(encoded,'base64');
  await writeFile(resolve(out,name),bytes);
  return bytes;
};
const phaseResources = () => page.evaluate(() => {
  const records = performance.getEntriesByType('resource')
    .filter(entry=>new URL(entry.name, location.href).origin === location.origin)
    .map(entry=>({path:new URL(entry.name,location.href).pathname, wire:entry.transferSize,
      encoded:entry.encodedBodySize, decoded:entry.decodedBodySize}));
  const sum = name=>records.reduce((n,item)=>n+item[name],0);
  return {totalWire:sum('wire'),totalEncoded:sum('encoded'),totalDecoded:sum('decoded'),records, renderScale:document.querySelector('canvas')?.dataset.nisScale ?? null,
    autoScale:document.querySelector('canvas')?.dataset.nisAuto ?? null};
});
const waitForLock = (timeout) => page.waitForFunction(
  () => document.pointerLockElement === document.querySelector('canvas'), {}, {timeout});
async function waitForWorld() {
  await page.locator('canvas[data-nis-ready="true"],canvas[data-nis-load-error="true"]')
    .waitFor({state:'visible',timeout:90000});
  assert.equal(await page.locator('canvas[data-nis-load-error="true"]').count(),0,'Game reported a loading failure');
}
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
  phases.menu = await phaseResources();
  logStep(`menu ${bootMs}ms and ${phases.menu.totalWire} bytes`);
  if (deferredPattern) {
    assert.ok(!phases.menu.records.some(entry=>deferredPattern.test(entry.path)) &&
      ![...requests.keys()].some(path=>deferredPattern.test(path)), 'Deferred pack was not requested before Play');
  }
  await capture('01-menu.png');

  if (!bootOnly) {
    if (fixedResolution) {
      await page.mouse.click(990,50); // Settings
      await page.waitForTimeout(800);
      await page.mouse.click(358,565); // Auto resolution, minus/toggle off
      await page.waitForTimeout(800);
      await capture('01b-fixed-settings.png');
      await page.mouse.click(260,627); // Done
      await page.waitForTimeout(800);
    }
    if (rejectSoloOnce) {
      const soloPattern = /[\/]rc07-solo-[a-f0-9]{64}\.pck(?:\?.*)?$/;
      assert.ok(deferredPattern != null, 'A deferred pack pattern is required for the retry test');
      await page.route(soloPattern, route=>route.abort('failed'),{times:1});
      await page.mouse.click(260,505);
      await page.locator('canvas[data-nis-load-error="true"]').waitFor({timeout:90000});
      assert.equal(await page.locator('canvas[data-nis-ready="true"]').count(),0,'Never ready with missing Solo pack');
      await capture('01c-deferred-rejected.png');
      rejectedRetry = true;
      // Verify exactly our own injected request failed before accepting its
      // two engine/browser diagnostics. Other requests and script errors still fail.
      assert.equal(failedRequests.length,1,'Only the injected request should fail');
      assert.ok(failedRequests[0].loopback && soloPattern.test(failedRequests[0].path) &&
        failedRequests[0].error==='net::ERR_FAILED','Expected synthetic loopback pack failure');
      const oneOf = [value=>value==='Failed to load resource: net::ERR_FAILED',
        value=>value.startsWith('TypeError: Failed to fetch') && value.includes('_godot_js_fetch_create')];
      for (const pattern of oneOf) {
        const i = errors.findIndex(pattern);
        if (i>=0) expectedErrors.push(errors.splice(i,1)[0]);
      }
    }
    const freeStart = performance.now();
    await page.mouse.click(260,505);  // Living School, Play (default Free Play)
    if (rejectedRetry) await page.locator('canvas[data-nis-load-error="true"]').waitFor({state:'detached',timeout:12000});
    // The game sets this only after collision tiles and the spawn are ready.
    // Pointer lock is not gameplay readiness: the click may capture before loading.
    await waitForWorld();
    freeMs = Math.round(performance.now()-freeStart);
    phases.firstReady = await phaseResources();
    logStep(`world ready ${freeMs}ms after Play, ${phases.firstReady.totalWire} bytes total`);
    if (fixedResolution) {
      assert.notEqual(phases.firstReady.renderScale, null, 'Fixed target must report actual render scale');
      assert.equal(Number(phases.firstReady.renderScale),1,'Fixed test plays at Medium 100% render scale');
    }
    if (deferredPattern) {
      const packs = phases.firstReady.records.filter(entry=>deferredPattern.test(entry.path) && entry.decoded>0);
      assert.ok(packs.some(entry=>entry.path.includes('rc07-shared-')) && packs.some(entry=>entry.path.includes('rc07-solo-')),
        'Both deferred packs completed before actual Solo readiness');
      if (rejectSoloOnce) {
        const count = name => [...requests].filter(([file])=>file.includes(`rc07-${name}-`)).reduce((n,[,hits])=>n+hits,0);
        assert.equal(count('shared'),1,'Retry reuses the already validated shared pack');
        assert.equal(count('solo'),2,'Retry requests the rejected Solo pack again');
      }
    }
    if (!await page.evaluate(() => !!document.pointerLockElement)) await page.mouse.click(640,350);
    await waitForLock(12000);
    locked = true;
    await page.waitForTimeout(400);
    const before = await capture('02-entered-free.png');
    if (!entryOnly) {
      await sampleTree();
      walkStarted = true;
      await page.evaluate(() => window.qaFrameTimes.length=0);
      await page.keyboard.down('w'); await page.waitForTimeout(1900); await page.keyboard.up('w');
      await page.keyboard.down('d'); await page.waitForTimeout(1100); await page.keyboard.up('d');
      await page.waitForTimeout(400);
      await page.evaluate(() => window.qaWalkFrames = [...window.qaFrameTimes]);
      await sampleTree();
      walkStarted = false;
      const after = await capture('03-walk.png');
      // Ignore captions, pause fade and pointer state. Decode a centered world-only
      // crop and require a meaningful pixel change, not merely different PNG bytes.
      walkFrameDiff = await page.evaluate(async encoded => {
        const decode = async base64 => {
          const bytes = Uint8Array.from(atob(base64), c=>c.charCodeAt(0));
          const image = await createImageBitmap(new Blob([bytes],{type:'image/png'}));
          const canvas = new OffscreenCanvas(560,270);
          const cx = Math.floor((image.width-560)/2), cy = Math.floor((image.height-270)/2);
          const context = canvas.getContext('2d');
          context.drawImage(image,cx,cy,560,270,0,0,560,270);
          image.close();
          return context.getImageData(0,0,560,270).data;
        };
        const [a,b] = await Promise.all(encoded.map(decode));
        let changed = 0;
        for (let i=0;i<a.length;i+=4)
          changed += +(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>=21);
        return changed/(a.length/4);
      },[before.toString('base64'),after.toString('base64')]);
      compared = walkFrameDiff>=0.025;
      assert.ok(compared, 'walk changed at least 2.5% of a world-only rendered crop');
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
      if (warmReload) {
        const beforeWarm = [...requests].filter(([name])=>deferredPattern?.test(name));
        const warmStart = performance.now();
        await page.mouse.click(260,505);
        await waitForWorld();
        warmMs = Math.round(performance.now()-warmStart);
        assert.deepEqual([...requests].filter(([name])=>deferredPattern?.test(name)), beforeWarm,
          'Reentering Solo in the same tab does not fetch deferred packs again');
        phases.repeatReady = await phaseResources();
        await capture('06-warm-free.png');
      }
    }
  }
  assert.deepEqual(errors, [], 'No engine or browser errors');
} catch (error) {
  await capture('failure.png').catch(() => {});
  process.exitCode = 1;
  errors.push(String(error));
} finally {
  clearInterval(interval);
  await sampleTree();
  phases.finished = await phaseResources().catch(()=>null);
  const perf = await page.evaluate(() => {
    const delta = window.qaWalkFrames ?? [];
    const sorted = [...delta].sort((a,b)=>a-b);
    const gl = window.qaWebGL;
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return {
      frames:delta.length,
      fps:delta.length ? 1000*delta.length/delta.reduce((a,b)=>a+b,0) : null,
      minFramesForPercentiles:20,
      sampleLimited:delta.length<20,
      p95:sorted[Math.floor(sorted.length*.95)] ?? null,
      p99:sorted[Math.floor(sorted.length*.99)] ?? null,
      webglRenderer:ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null,
      drawingBuffer:gl ? [gl.drawingBufferWidth, gl.drawingBufferHeight] : null,
      resourcesTransferred:performance.getEntriesByType('resource')
        .reduce((sum, item) => sum+item.transferSize,0),
    };
  }).catch(() => null);
  const report = {bootOnly, entryOnly, fixedResolution, warmReload, rejectSoloOnce, rejectedRetry, bootMs, freeMs, warmMs, locked, resumed, returned, frameChanged:compared, walkFrameDiff,
    perf, assets:Object.fromEntries(assets), requests:Object.fromEntries(requests), engineNotes, phases, chromiumProcesses:stats, failedRequests, expectedErrors, errors, warnings};
  await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
  await browser.close();
}
