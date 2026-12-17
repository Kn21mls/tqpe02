// Real Web boot regression: failed WASM while the otherwise valid menu
// pack is still transferring. Both roots must be staged local Web exports.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';

const [oldRoot, newRoot] = process.argv.slice(2);
if (!oldRoot || !newRoot) throw new Error('Usage: node tools/check-godot-foyer-sticky-retry.mjs <old-export> <new-export>');
let staged, broken, pendingMenu, menuBytes;
const sent = 64 * 1024;
const burst = 1024 * 1024;
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  // Only serve the local Godot export, never adjacent files.
  const name = path.slice('/godot/'.length);
  if (!path.startsWith('/godot/') || !/^[a-z0-9.-]+$/i.test(name) || name.includes('..')) {
    res.writeHead(404).end();
    return;
  }
  const file = join(staged, name);
  let size;
  try { size = statSync(file).size; } catch { res.writeHead(404).end();return; }
  const mime = {'.wasm':'application/wasm','.html':'text/html; charset=utf-8','.png':'image/png','.js':'application/javascript'}[extname(file)]
    || 'application/octet-stream';
  const headers = {'Content-Type':mime, 'Cache-Control':'no-store'};
  if (broken && name === 'index.wasm') {
    res.writeHead(200,headers).end(new Uint8Array(24));
    return;
  }
  res.writeHead(200,{...headers, 'Content-Length':size});
  if (broken && name === 'index.pck') {
    assert.ok(size>sent+burst,'expected real menu pack');
    menuBytes=readFileSync(file);
    pendingMenu=res;
    res.write(menuBytes.subarray(0,sent));
    return;
  }
  createReadStream(file).pipe(res);
});
await new Promise(ready=>server.listen(0,'127.0.0.1',ready));
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM_EXECUTABLE,
  args:['--disable-dev-shm-usage',...(process.env.NIS_WEB_SOFTWARE==='1'
    ? ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] : [])],
});
try {
  const checks = [[oldRoot,'ru',false],[newRoot,'ru',true],[newRoot,'en',true]];
  for (const [dir,language,updated] of checks) {
    staged=resolve(dir);
    broken=true;
    pendingMenu=null;
    menuBytes=null;
    const ctx=await browser.newContext({viewport:{width:640,height:360},reducedMotion:'reduce'});
    try {
      const page=await ctx.newPage();
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      await page.addInitScript(lang=>localStorage.setItem('nis-language',lang),language);
      const cdp=await ctx.newCDPSession(page);
      await cdp.send('Network.enable');
      let pckId, pckBytes=0;
      let burstObserved;
      const pckBurst=new Promise(yes=>{burstObserved=yes;});
      cdp.on('Network.responseReceived',({requestId,response})=>{
        if (broken && new URL(response.url).pathname.endsWith('/index.pck')) pckId=requestId;
      });
      cdp.on('Network.dataReceived',({requestId,dataLength})=>{
        if (requestId!==pckId) return;
        pckBytes+=dataLength;
        if (pckBytes>=sent+burst) burstObserved();
      });
      const start=performance.now();
      await page.goto('http://127.0.0.1:'+server.address().port+'/godot/index.html',{waitUntil:'domcontentloaded',timeout:12000});
      const retry=page.locator('#retry');
      await retry.waitFor({state:'visible',timeout:12000});
      const before=Math.round(performance.now()-start);
      const text=await page.locator('#message').textContent();
      assert.ok(pendingMenu && !pendingMenu.writableFinished);
      assert.equal(await page.locator('canvas[data-nis-page]').count(),0,'booted malformed WASM');
      assert.equal(await page.locator('html').getAttribute('lang'),language);
      pendingMenu.write(menuBytes.subarray(sent,sent+burst));
      let timer;
      try {
        await Promise.race([pckBurst,new Promise((_,reject)=>{
          timer=setTimeout(()=>reject(new Error('Chromium did not receive the late PCK bytes')),5000);
        })]);
      } finally { clearTimeout(timer); }
      // Existing Loader publishes progress via requestAnimationFrame.
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))));
      const lateText=await page.locator('#message').textContent();
      const visible=await retry.isVisible();
      const row={updated,language,failedAtMs:before,pckBytes,persistentRetry:visible,firstMessage:text,afterBytes:lateText};
      if (!updated) {
        assert.equal(visible,false,'old foyer did not reproduce the vanished Retry');
        assert.notEqual(lateText,text);
      } else {
        assert.equal(visible,true,'late menu progress hid fatal Retry');
        assert.equal(lateText,text,'late menu progress overwrote the failure');
        assert.match(text,language==='ru'?/файл игры.*повреждён/i:/a game file.*damaged/i);
        assert.ok(await page.locator('#legacy-entry').isVisible(),'legacy fallback was lost');
        assert.equal(await page.locator('#progress').isVisible(),false);
        broken=false;
        const retried=performance.now();
        await retry.click();
        await page.locator('canvas[data-nis-page="main"]').waitFor({timeout:40000});
        await page.locator('#status').waitFor({state:'detached',timeout:5000});
        row.menuAfterClickMs=Math.round(performance.now()-retried);
      }
      assert.deepEqual(errors,[]);
      console.log(JSON.stringify(row));
    } finally {
      await ctx.close();
      pendingMenu?.destroy();
    }
  }
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
