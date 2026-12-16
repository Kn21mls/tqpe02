// Check the release shell against the real engine. Intentionally abort only
// the first loader request, then use the visible retry on the same page.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
const url = new URL(process.argv[2]);
assert.equal(url.hostname,'127.0.0.1');
const out=resolve(process.argv[3]);
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--enable-gpu','--ignore-gpu-blocklist','--enable-unsafe-swiftshader']});
try {
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/index.js',r=>r.abort('failed'),{times:1});
  await page.goto(url.href);
  await page.locator('#retry').waitFor({state:'visible',timeout:6000});
  await page.waitForTimeout(460);
  await page.screenshot({path:out+'/error.png'});
  await page.route('**/index.wasm',async r=>{await new Promise(resolve=>setTimeout(resolve,1200)); await r.continue();},{times:1});
  await page.locator('#retry').click();
  await page.waitForTimeout(440);
  await page.screenshot({path:out+'/loading.png'});
  await page.locator('#status').waitFor({state:'detached',timeout:60000});
  await page.locator('canvas[data-nis-page="main"]').waitFor();
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:390,height:844});
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('canvas[data-nis-reduced="true"]').waitFor({timeout:60000});
  await page.locator('#status').waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
  console.log('FOYER PASS – failed JS, retry, real menu, 390×844, reduced motion');
} finally {await browser.close();}
