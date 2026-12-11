import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {setTimeout as wait} from 'node:timers/promises';

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:4731');
assert.equal(base.hostname,'127.0.0.1','loopback-only QA');
assert.equal(base.protocol,'http:');
const browser = await chromium.launch({
  executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
  args:['--no-sandbox','--disable-dev-shm-usage','--disable-renderer-backgrounding','--disable-background-timer-throttling',
    ...(process.env.NIS_OPERATORS_SOFTWARE === '1' ? ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] : [])],
});
const errors=[];
const framingRun = process.env.NIS_OPERATORS_FRAMING === '1';
const narrow = framingRun && process.env.NIS_OPERATORS_COMPACT_VIEW === '1';
const poseTimes = [[],[]];
let lastHostPose;
try {
  const [a,b]=await Promise.all([0,1].map(async index=>{
    const page=await browser.newPage({viewport:narrow ? {width:384,height:300} : {width:480,height:340}});
    page.on('pageerror',err=>errors.push(err.message));
    page.on('websocket',socket=>socket.on('framesent',({payload})=>{
      const message=JSON.parse(payload);
      if(message.type==='pose'){
        const at=Date.now();
        poseTimes[index].push(at);
        if(!index) lastHostPose={at,pitch:message.pitch};
      }
    }));
    await page.addInitScript(compact=>localStorage.setItem('tapeSettings',
      JSON.stringify({quality:'potato',effects:false,...(compact && {fov:55})})),narrow);
    return page;
  }));
  const entry=base.origin+'/?operators=1&debug=1#play';
  await a.goto(entry);
  await a.waitForFunction(()=>!document.querySelector('#mode-operators').classList.contains('is-locked'));
  await a.locator('#create-room').click();
  await a.waitForFunction(()=>/^[0-9A-F]{10}$/.test(document.querySelector('#room-invite-code').textContent.trim()));
  const code=(await a.locator('#room-invite-code').textContent()).trim();
  await a.waitForSelector('#tour.live-view',{timeout:90000});
  await b.goto(entry);
  await b.locator('#room-code').fill(code);
  await b.locator('#join-room-submit').click();
  await b.waitForSelector('#tour.live-view',{timeout:90000});
  await a.locator('#school-room-start').click();
  await Promise.all([a,b].map(page=>page.waitForFunction(()=>window.nisSchoolRoom()?.operators?.phase==='filming')));
  if (framingRun) {
    for(const page of [a,b]) await page.waitForFunction(()=>window.nisNetworkPose());
    const bp=await b.evaluate(()=>window.nisNetworkPose());
    await a.evaluate(other=>{
      const {camera}=window.nisScene();
      window.nisFurnitureAim(camera.position.toArray(),[other[0],other[1]+1.39,other[2]]);
    },bp);
    assert.match(await a.locator('#operators-team-target').textContent(),/1[.,]5/);
    await a.locator('#operators-record-button').click();
    const captureBegan=Date.now();
    await a.waitForFunction(ms=>window.nisSchoolRoom()?.operators?.recording?.elapsed>=ms,narrow ? 11500 : 6500);
    console.log('Observed camera/subject pose cadence during capture:',poseTimes.map(times=>{
      const live=times.filter(at=>at>=captureBegan);
      const gaps=live.slice(1).map((at,i)=>at-live[i]);
      return {messages:live.length,maxGap:gaps.length ? Math.max(...gaps) : null};
    }));
    await a.locator('#operators-record-button').click();
    await a.locator('#operators-review-button').click();
    for (const page of [a,b]) {
      await page.waitForFunction(()=>window.nisSchoolRoom()?.operators?.result);
      assert.equal(await page.evaluate(()=>window.nisSchoolRoom().operators.result.score),8);
    }
    await a.locator('#operators-clip-1').click();
    for(const page of [a,b]){
      await page.waitForFunction(()=>window.__nisDebug?.()?.operatorsPlaybackFrames>0);
      await page.waitForFunction(()=>document.querySelector('#operators-hud output')?.textContent.includes('framing'));
    }
    assert.deepEqual(errors,[]);
    console.log('PASS two independently rendered authored school clients: sustained framing earned one 8-point clip and both rendered the shared event.');
  } else {
    for(const page of [a,b]){
      assert.match(await page.locator('#operators-team-target').textContent(),/160/);
      assert.equal(await page.locator('#operators-team-result').isHidden(),true);
    }
    await a.locator('#operators-review-button').click();
    await Promise.all([a,b].map(page=>page.waitForFunction(()=>window.nisSchoolRoom()?.operators?.result?.targetReached===false)));
    for(const page of [a,b]) assert.match(await page.locator('#operators-team-result').textContent(),/цель не достигнута|target missed/);
    assert.match(await a.locator('#operators-rematch-button').textContent(),/Повторить попытку|Retry target/);
    await a.locator('#operators-rematch-button').click();
    await Promise.all([a,b].map(page=>page.waitForFunction(()=>window.nisSchoolRoom()?.round===2 && window.nisNetworkPose())));
    console.log('Both real rendered school clients saw missed target and entered clean Retry target through normal controls.');
    const bp=await b.evaluate(()=>window.nisNetworkPose());
    const aim=()=>a.evaluate(other=>{
      const {camera}=window.nisScene();
      window.nisFurnitureAim(camera.position.toArray(),[other[0],other[1]+1.20,other[2]]);
    },bp);
    await aim();
    await a.locator('#operators-record-button').click();
    await a.waitForFunction(()=>window.nisSchoolRoom()?.operators?.recording);
    await b.locator('#viewport canvas').click({position:{x:32,y:245}});
    await b.waitForFunction(()=>document.pointerLockElement?.tagName==='CANVAS');
    await b.evaluate(()=>{document.getElementById('emote-choice').value='clap';});
    await aim();
    const earliest=Date.now();
    while(!(lastHostPose && lastHostPose.at>=earliest && Date.now()-lastHostPose.at<180 && lastHostPose.pitch<-.2)){
      assert.ok(Date.now()-earliest<8000,'wait for fresh recording pose under cloud renderer');
      await wait(25);
    }
    await b.keyboard.press('KeyB');
    await b.evaluate(()=>document.exitPointerLock());
    await a.waitForFunction(()=>window.nisSchoolRoom()?.operators?.recording?.elapsed>1200);
    await a.locator('#operators-record-button').click();
    await a.locator('#operators-review-button').click();
    const get=page=>page.evaluate(()=>window.nisSchoolRoom()?.operators?.result);
    for(const page of [a,b]){
      await page.waitForFunction(()=>window.nisSchoolRoom()?.operators?.result);
      const result=await get(page);
      assert.equal(result.score,12,'approved visible B emote in second round');
      assert.equal(result.targetReached,true);
      assert.match(await page.locator('#operators-team-result').textContent(),/цель достигнута|target reached/);
    }
    await a.locator('#operators-clip-1').click();
    for(const page of [a,b]) await page.waitForFunction(()=>window.__nisDebug?.()?.operatorsPlaybackFrames>0);
    for(const page of [a,b]) await page.waitForFunction(()=>window.nisSchoolRoom()?.operators?.result?.teamRequesters===2);
    assert.deepEqual(await get(a),await get(b));
    assert.deepEqual(errors,[]);
    console.log('PASS two real rendered clients: target missed → normal Retry target → 12 point emote reaches target on both → shared rendered clip.');
  }
} finally {
  await browser.close();
}
