import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const base=new URL(process.argv[2] ?? 'http://127.0.0.1:8877');
const out=process.argv[3] ?? '/tmp/nis-w22-lighting-shots';
assert.ok(['127.0.0.1','localhost','[::1]'].includes(base.hostname));
await mkdir(out,{recursive:true});
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM_EXECUTABLE_PATH ?? '/usr/bin/chromium',
  args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
});
try {
  const page=await browser.newPage({viewport:{width:960,height:560},deviceScaleFactor:1});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if (/WebGLProgram: Shader Error/i.test(message.text())) errors.push(message.text());});
  await page.addInitScript(()=>localStorage.setItem('tapeSettings',JSON.stringify({quality:'low',effects:false,'school-audio':false})));
  await page.goto(base.origin+'/?lightingProbe=baseline#play');
  assert.equal(await page.evaluate(()=>window.nisLightingShot?.('corridor','tungsten') ?? null),null);
  await page.locator('#mode-free').click();
  await page.locator('#start-solo').click();
  await page.waitForFunction(()=>document.querySelector('#tour.live-view canvas') && !!window.nisLightingShot,null,
    {timeout:180000});
  await page.locator('#viewport canvas').waitFor({timeout:180000});
  await page.waitForFunction(()=>Boolean(window.nisLightingShot('corridor','baseline')),null,{timeout:180000});
  const frames=[];
  for(const view of ['corridor','classroom']) {
    for(const preset of ['baseline','fluorescent','tungsten']) {
      const capture=await page.evaluate(([view,preset])=>window.nisLightingShot(view,preset),[view,preset]);
      assert.ok(capture?.calls>0);
      const bytes=Buffer.from(capture.url.split(',')[1],'base64');
      assert.ok(bytes.length>4000,'actual WebGL raster must not be blank');
      const {url,...summary}=capture;
      const file=view+'-'+preset+'.png';
      await writeFile(join(out,file),bytes);
      frames.push({view,preset,file,...summary});
    }
    const views=frames.filter(frame=>frame.view===view);
    assert.ok(views.every(view=>view.calls===views[0].calls && view.triangles===views[0].triangles),'same pass/draw accounting');
  }
  assert.deepEqual(errors,[]);
  await writeFile(join(out,'measurements.json'),JSON.stringify({renderer:'Chromium WebGL / SwiftShader; not a physical FPS test',frames},null,2));
} finally {await browser.close();}
