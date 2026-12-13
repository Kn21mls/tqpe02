import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {once} from 'node:events';
import {chromium} from '@playwright/test';

const html = `<!doctype html><meta charset="utf-8">
<script type="importmap">{"imports":{"three":"/three.module.js"}}</script>
<script type="module">
  import * as T from 'three';
  import {createFinder} from '/operator-finder.js';
  window.checkFinder = () => {
    const renderer = new T.WebGLRenderer({preserveDrawingBuffer:true});
    renderer.setSize(640,360);
    const scene = new T.Scene();
    const active = new T.PerspectiveCamera(72,640/360,.1,50);
    const target = new T.WebGLRenderTarget(640,360);
    const camera = createFinder();
    const textures = new Set();
    const render = renderer.render.bind(renderer);
    let passes = 0;
    renderer.render = (s,v) => { if (s === scene) passes++; render(s,v); };
    const setTarget = renderer.setRenderTarget.bind(renderer);
    let finderTarget;
    renderer.setRenderTarget = t => {
      if (t?.texture === camera.panel.uniforms.feed.value) finderTarget = t;
      setTarget(t);
    };
    const state = {takeCount:1,recording:{elapsed:1100}};
    const read = () => {
      const pixel = new Uint8Array(4);
      renderer.readRenderTargetPixels(finderTarget,160,80,1,1,pixel);
      textures.add(finderTarget.texture);
      return Array.from(pixel);
    };
    const opts = {quality:'potato',touch:false,slow:false,close:true,state};
    try {
      scene.background = new T.Color(0x18d020);
      renderer.render(scene,active);
      camera.refresh(renderer,scene,active,null,{...opts,time:100});
      const direct = {pixel:read(),passes,mode:camera.path,frames:camera.frames,defaultTarget:renderer.getRenderTarget() === null};
      // Render new game pixels; no capture occurs inside the handset overlay.
      scene.background.set(0xd01d26);
      renderer.setRenderTarget(target);
      renderer.render(scene,active);
      renderer.setRenderTarget(null);
      camera.refresh(renderer,scene,active,target.texture,{...opts,time:250});
      const offscreen = {pixel:read(),passes,mode:camera.path,frames:camera.frames};
      active.aspect = .65;
      active.updateProjectionMatrix();
      scene.background.set(0x1535db);
      camera.refresh(renderer,scene,active,null,{...opts,time:400,touch:true});
      const fallback = {pixel:read(),passes,mode:camera.path,frames:camera.frames};
      camera.refresh(renderer,scene,active,null,{...opts,time:450,touch:true});
      return {direct,offscreen,fallback,totalFrames:camera.frames,fallbackFrames:camera.fallbackFrames,
        sameFinderTexture:textures.size === 1,autoClear:renderer.autoClear,bound:renderer.getRenderTarget() !== null};
    } finally {
      camera.dispose();
      target.dispose();
      renderer.dispose();
    }
  };
</script>`;
const files = new Map([
  ['/three.module.js', new URL('../node_modules/three/build/three.module.js', import.meta.url)],
  ['/three.core.js', new URL('../node_modules/three/build/three.core.js', import.meta.url)],
  ['/operator-finder.js', new URL('../operator-finder.js', import.meta.url)],
  ['/operator-device.js', new URL('../operator-device.js', import.meta.url)],
]);
const local = createServer(async (req,res) => {
  if (req.url === '/') { res.setHeader('Content-Type','text/html'); return res.end(html); }
  const path = files.get(req.url);
  if (!path) { res.statusCode = 404; return res.end(); }
  res.setHeader('Content-Type','text/javascript');
  res.end(await readFile(path));
});
local.listen(0,'127.0.0.1');
await once(local,'listening');
let browser;
try {
  browser = await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
    args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => {
    if (/Shader Error|GL_INVALID_|INVALID_FRAMEBUFFER_OPERATION/.test(msg.text())) errors.push(msg.text());
  });
  await page.goto('http://127.0.0.1:' + local.address().port);
  await page.waitForFunction(() => !!window.checkFinder);
  const report = await page.evaluate(() => window.checkFinder());
  for (const [index, key] of ['direct','offscreen','fallback'].entries()) {
    assert.equal(report[key].passes,index + 1, 'the scene draws only once unless the optics actually require it');
    const colorChannel = key === 'direct' ? 1 : key === 'offscreen' ? 0 : 2;
    const pixel = report[key].pixel;
    assert.ok(pixel[colorChannel] > Math.max(...pixel.filter((_, i) => i !== colorChannel && i < 3)) + 50, `live scene color in ${key} finder`);
  }
  assert.equal(report.direct.mode,'direct-crop');
  assert.equal(report.offscreen.mode,'offscreen-crop');
  assert.equal(report.fallback.mode,'optical-fallback');
  assert.equal(report.totalFrames,3,'mobile fallback is cadence limited');
  assert.equal(report.fallbackFrames,1);
  assert.equal(report.sameFinderTexture,true);
  assert.equal(report.direct.defaultTarget,true);
  assert.equal(report.autoClear,true);
  assert.equal(report.bound,false);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify(report));
} finally {
  await browser?.close();
  local.close();
}
