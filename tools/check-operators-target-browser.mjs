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
let lastHostPose;
try {
  const [a,b]=await Promise.all([0,1].map(async index=>{
    const page=await browser.newPage({viewport:{width:480,height:340}});
    page.on('pageerror',err=>errors.push(err.message));
    if(!index) page.on('websocket',socket=>socket.on('framesent',({payload})=>{
      const message=JSON.parse(payload);
      if(message.type==='pose')lastHostPose={at:Date.now(),pitch:message.pitch};
    }));
    await page.addInitScript(()=>localStorage.setItem('tapeSettings',JSON.stringify({quality:'potato',effects:false})));
    return page;
  }));
  const entry=base.origin+'/?debug=1';
  await a.goto(entry);
  await a.waitForFunction(()=>!document.querySelector('#mode-operators').classList.contains('is-locked'));
  await a.goto(new URL('/index.html#play', a.url()).href);
  await a.locator('#mode-operators').click();
  await a.locator('#start-room').click();
  await a.locator('#create-room').click();
  await a.waitForFunction(()=>/^[A-HJ-NP-Z2-9]{5}$/.test(document.querySelector('#room-invite-code').textContent.trim()));
  const code=(await a.locator('#room-invite-code').textContent()).trim();
  await a.waitForSelector('#tour.live-view',{timeout:90000});
  await b.goto(entry);
  await b.goto(new URL('/index.html?entry=join', b.url()).href);
  await b.locator('#room-code').fill(code);
  await b.locator('#join-room-submit').click();
  await b.waitForSelector('#tour.live-view',{timeout:90000});
  await a.locator('#school-room-start').click();
  await Promise.all([a,b].map(page=>page.waitForFunction(()=>window.nisSchoolRoom()?.operators?.phase==='filming')));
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
} finally {
  await browser.close();
}
