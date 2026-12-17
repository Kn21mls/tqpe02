import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { createReadStream, openSync, closeSync, readSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, extname, join, resolve } from 'node:path';

const [directory,scenario='bad-wasm'] = process.argv.slice(2);
if (!directory || !['bad-wasm','short-wasm','stalled-wasm','short-menu','healthy'].includes(scenario))
  throw new Error('Usage: node tools/check-godot-startup-browser.mjs <staged web export> [bad-wasm|short-wasm|stalled-wasm|short-menu|healthy]');
const dir = resolve(directory);
const outcomes = [], requested = [];
let fault = scenario, stopped = 0;
function first(file,n) {
  const fd=openSync(file,'r');
  const data=Buffer.alloc(n);
  try { assert.equal(readSync(fd,data,0,n,0),n); return data; } finally {closeSync(fd);}
}
const server=createServer((req,res)=>{
  const name = basename(new URL(req.url,'http://localhost').pathname);
  if (!/^[a-z0-9.-]+$/i.test(name) || name.includes('..')) {res.writeHead(404).end();return;}
  const file=join(dir,name);
  let size;
  try {size=statSync(file).size;} catch {res.writeHead(404).end();return;}
  const type={'.html':'text/html; charset=utf-8','.js':'application/javascript','.wasm':'application/wasm','.png':'image/png'}[extname(file)]||'application/octet-stream';
  const headers={'Content-Type':type,'Cache-Control':'no-store'};
  requested.push({fault,name,t:Date.now()});
  if (name==='index.wasm' && fault==='bad-wasm') {
    res.writeHead(200,headers).end(new Uint8Array(24));
    return;
  }
  if (name==='index.wasm' && fault==='short-wasm') {
    res.writeHead(200,headers).end(first(file,64));
    return;
  }
  if (name==='index.wasm' && fault==='stalled-wasm') {
    res.writeHead(200,{...headers,'Content-Length':size});
    res.write(first(file,128));
    res.once('close',()=> { if(!res.writableFinished) stopped++; });
    return;
  }
  if (name==='index.pck' && fault==='short-menu') {
    res.writeHead(200,headers).end(first(file,8192));
    return;
  }
  res.writeHead(200,{...headers,'Content-Length':size});
  createReadStream(file).pipe(res);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try {
  browser=await chromium.launch({
    executablePath:process.env.CHROMIUM_EXECUTABLE,
    headless:true,
    args:['--disable-dev-shm-usage', ...(process.env.NIS_WEB_SOFTWARE==='1'
      ? ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] : [])],
  });
  const ctx=await browser.newContext({viewport:{width:640,height:360}});
  const page=await ctx.newPage();
  const errors=[], failed=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('requestfailed',r=>failed.push([new URL(r.url()).pathname,r.failure()?.errorText]));
  const warmURL='http://127.0.0.1:'+server.address().port+'/godot/index.html';
  const since=performance.now();
  await page.goto(warmURL,{waitUntil:'domcontentloaded',timeout:20000});
  if (scenario!=='healthy') {
    try {
      await page.locator('#retry:not([hidden])').waitFor({timeout:scenario==='stalled-wasm'?33000:10000});
    } catch(e) {
      console.log('Boot never exposed Retry:',await page.locator('#status').innerText().catch(()=>null),errors,requested);
      throw e;
    }
    const retryVisible=Math.round(performance.now()-since);
    assert.equal(await page.locator('canvas[data-nis-ready],canvas[data-nis-page]').count(),0,'rendered game without valid startup');
    assert.deepEqual(errors,[],'unhandled exception');
    const retryText=await page.locator('#message').innerText();
    console.log('Retry exposed',scenario,retryVisible,retryText);
    outcomes.push({retryVisible,retryText,stopped,errors:[...errors],failed:[...failed]});
    if(scenario==='stalled-wasm'){
      const limit = Number(process.env.NIS_STALL_MS ?? 25000);
      assert.ok(retryVisible >= limit - 100, 'deadline fired much too early');
      assert.ok(retryVisible <= limit + 7000, 'deadline failed to bound the wait');
      assert.ok(stopped>=1,'browser did not cancel stalled startup body');
      assert.equal(requested.filter(q=>q.fault===scenario && q.name==='index.wasm').length,1,
        'a stalled bootstrap should not restart the wait automatically');
    }
    if (!process.env.NIS_SKIP_RECOVERY) {
      fault='healthy';
      const at=performance.now();
      await page.locator('#retry').click();
      await page.locator('canvas[data-nis-page="main"]').waitFor({timeout:40000});
      outcomes.push({menuAfterRetry:Math.round(performance.now()-at)});
    }
  } else {
    await page.locator('canvas[data-nis-page="main"]').waitFor({timeout:40000});
    outcomes.push({healthyMenu:Math.round(performance.now()-since)});
  }
  if (process.env.NIS_PLAY==='1') {
    await page.locator('canvas').focus();
    const start=performance.now();
    await page.keyboard.press('Enter');
    const canvas=page.locator('canvas[data-nis-ready="true"]');
    await canvas.waitFor({timeout:85000});
    const playToReady=Math.round(performance.now()-start);
    if (!await page.evaluate(()=>document.pointerLockElement===document.querySelector('canvas'))) await page.mouse.click(320,180);
    await page.waitForFunction(()=>document.pointerLockElement===document.querySelector('canvas'),null,{timeout:8000});
    const a=(await canvas.screenshot({timeout:12000})).toString('base64');
    await page.keyboard.down('w');
    await page.waitForTimeout(1100);
    await page.keyboard.up('w');
    const b=(await canvas.screenshot({timeout:12000})).toString('base64');
    const change=await page.evaluate(async ([a,b])=>{
      const decode = async s => {
        const im=await createImageBitmap(new Blob([Uint8Array.from(atob(s),c=>c.charCodeAt(0))],{type:'image/png'}));
        const c=new OffscreenCanvas(330,170).getContext('2d');
        c.drawImage(im,155,65,330,170,0,0,330,170);
        return c.getImageData(0,0,330,170).data;
      };
      const [x,y]=await Promise.all([decode(a),decode(b)]);
      let diff=0;
      for(let i=0;i<x.length;i+=4) if(Math.abs(x[i]-y[i])+Math.abs(x[i+1]-y[i+1])+Math.abs(x[i+2]-y[i+2])>=21)diff++;
      return diff/(x.length/4);
    },[a,b]);
    assert.ok(change>.025,'trusted W did not change the rendered world');
    outcomes.push({playToReady,pointerLock:true,movementScreenChange:+change.toFixed(4)});
  }
  assert.deepEqual(errors,[]);
  const receipt={scenario,browser:browser.version(),software:process.env.NIS_WEB_SOFTWARE==='1',outcomes,requested,errors,failed};
  console.log(JSON.stringify(receipt));
} finally {await browser?.close();server.closeAllConnections();server.close();}
