import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const base=new URL(process.argv[2] ?? 'http://127.0.0.1:8878');
const out=process.argv[3] ?? '/tmp/nis-w23-material-shots';
assert.ok(['127.0.0.1','localhost','[::1]'].includes(base.hostname));
await mkdir(out,{recursive:true});
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM_EXECUTABLE_PATH ?? '/usr/bin/chromium',
  args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
});
try {
  const page=await browser.newPage({viewport:{width:1152,height:648},deviceScaleFactor:1});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if (/WebGLProgram: Shader Error/i.test(message.text())) errors.push(message.text());});
  await page.addInitScript(()=>localStorage.setItem('tapeSettings',JSON.stringify({quality:'low',effects:false,'school-audio':false})));
  await page.goto(base.origin+'/?finishLab=1&debug=1#play');
  assert.equal(await page.evaluate(()=>window.nisSurfaceFinishShot?.('corridor',false) ?? null),null);
  await page.locator('#mode-free').click();
  await page.locator('#start-solo').click();
  await page.waitForFunction(()=>document.querySelector('#tour.live-view canvas') &&
    window.nisSurfaceFinishShot && window.__nisDebug?.().cover > 0,null,{timeout:180000});
  const frames=[];
  for(const view of ['corridor','classroom','atrium','desk']) {
    const captures = await page.evaluate(view=>[false,true].map(enabled=>window.nisSurfaceFinishShot(view,enabled)),view);
    for(const capture of captures) {
      assert.ok(capture?.calls>0);
      const bytes=Buffer.from(capture.url.split(',')[1],'base64');
      assert.ok(bytes.length>4000,'actual WebGL raster must not be blank');
      const {url,...summary}=capture;
      const file=view+'-'+(summary.enabled?'finish':'stock')+'.png';
      await writeFile(join(out,file),bytes);
      frames.push({...summary,file});
    }
    assert.ok(captures[0].url !== captures[1].url,'refinement must actually change the rendered pixels');
    for (const key of ['calls','triangles','fov','width','height','map','position','target','quality','effects']) {
      assert.deepEqual(captures[0][key],captures[1][key],view+'/'+key);
    }
  }
  assert.deepEqual(errors,[]);
  await writeFile(join(out,'measurements.json'),JSON.stringify({renderer:'Chromium WebGL / SwiftShader; times are one-shot submission/export, not FPS/GPU benchmarks',frames},null,2));
} finally {await browser.close();}
