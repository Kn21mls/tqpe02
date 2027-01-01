// Run against tools/lan-server.js --loopback --v108. Two independent pages,
// real buttons and keys. The local camera helper only aims at the other actor.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:4782');
assert.equal(base.hostname, '127.0.0.1');
const pictures = process.env.NIS_CHECK_PICTURES || 'test-results/premiere';
await mkdir(pictures, {recursive:true});
const browser = await chromium.launch({channel:'chromium', args:[
  '--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows',
  ...(process.platform === 'darwin' ? ['--use-angle=metal','--enable-gpu'] : []),
]});
const errors = [], pages = [];
const shot = (page,name) => page.screenshot({path:pictures+'/'+name+'.png',timeout:10000});
const op = page => page.evaluate(() => window.nisSchoolRoom()?.operators);
async function angle(from,to,height) {
  const actor = await to.evaluate(() => window.nisNetworkPose());
  await from.evaluate(({actor,height}) => {
    const {camera} = window.nisScene();
    window.nisFurnitureAim(camera.position.toArray(),[actor[0],actor[1]+height,actor[2]]);
  }, {actor,height});
}
async function take(camera,actor,emote) {
  await angle(camera,actor,emote ? 1.2 : 1.45);
  await shot(camera,emote?'held':'relay');
  const record = camera.locator('#operators-record-button');
  const toggle = () => camera === pages[0] ? camera.keyboard.press('KeyV') : record.tap();
  await camera.waitForTimeout(360);
  await toggle();
  await camera.waitForFunction(() => {
    const state = window.nisSchoolRoom().operators;
    return state.framed && state.recording?.elapsed > 900;
  },null,{timeout:9000});
  await shot(camera,emote?'record':'reverse');
  console.log('framed', (await op(camera)).lensPitch);
  if (emote) await actor.locator('#touch-emote').tap();
  else await actor.keyboard.press('Space');
  if (!emote) {
    await actor.waitForFunction(()=>window.nisNetworkBody() & 2);
    await actor.waitForFunction(()=>!(window.nisNetworkBody() & 2));
  }
  await actor.waitForTimeout(1050);
  await toggle();
  await camera.waitForFunction(() => !window.nisSchoolRoom().operators.recording);
  const state = await op(camera);
  console.log('take',state.takeCount, state.assignment);
  if (!state.assignment.kinds.includes(emote ? 'comedy' : 'stunt')) {
    await pages[0].keyboard.press('KeyP');
    await pages[0].locator('#operators-clip-'+state.takeCount).click({timeout:5000});
    await pages[0].waitForTimeout(500);
    assert.fail('The recorded action did not receive credit');
  }
}
try {
  for (let i=0;i<2;++i) {
    const page = await browser.newPage({viewport:i ? {width:850,height:480} : {width:1160,height:680},
      hasTouch:!!i, locale:'ru-RU'});
    pages.push(page);
    page.on('pageerror',e=>errors.push(e.message));
    if (process.env.NIS_TRACE) page.on('websocket', socket => {
      for (const dir of ['framesent','framereceived']) socket.on(dir,({payload})=>{
        const m = JSON.parse(payload);
        if (m.clip?.frames) console.log(JSON.stringify([m.clip.events,m.clip.frames.map(f=>[f.at,f.actors[0]?.[2]?.[0]])]));
        if (m.type === 'pose' && m.body) console.log('air',i,m.pose[1],m.body);
        if (['command-ack','emote','event','error'].includes(m.type)) console.log(i,dir,m.type,m.seq,m.accepted,m.emote);
      });
    });
    page.on('response',response=>{if (response.status()>=400) errors.push(response.status()+' '+response.url());});
    await page.addInitScript(()=>localStorage.setItem('tapeSettings', JSON.stringify({quality:'potato',effects:false})));
  }
  const [a,b] = pages;
  await a.goto(base.origin+'/index.html#play');
  await a.locator('#mode-operators:not(.is-locked)').click();
  await a.locator('#start-room').click();
  await a.locator('#create-room').click();
  await a.waitForSelector('#tour.live-view',{timeout:90000});
  const code = (await a.locator('#school-room-code').textContent()).trim();
  assert.match(code,/^[A-HJ-NP-Z2-9]{5}$/);
  console.log('host in school',a.url().split('#')[0]);
  await b.goto(base.origin+'/index.html?entry=join');
  await b.locator('#room-code').fill(code);
  await b.locator('#join-room-submit').click();
  await b.waitForSelector('#tour.live-view',{timeout:90000});
  await a.locator('#school-room-start').click();
  const both = fn=>Promise.all(pages.map(page=>page.waitForFunction(fn)));
  await both(()=>window.nisSchoolRoom()?.operators?.phase==='filming' && window.nisNetworkPose());
  for (const page of pages) assert.equal((await op(page)).target.amount,400);
  const [first,second] = await Promise.all(pages.map(p=>p.evaluate(()=>window.nisNetworkPose())));
  assert.ok(Math.hypot(first[0]-second[0],first[2]-second[2]) >= 2,'jump fits the first framing');
  for (const page of pages) {
    assert.equal(await page.locator('#school-room-code').isVisible(),false);
    assert.equal(await page.locator('#school-room-code').textContent(),'');
  }
  console.log('filming');
  await angle(b,a,1.2);
  await shot(b,'guest');
  await take(a,b,true);
  await a.keyboard.press('KeyH');
  await b.locator('#operators-accept-button').tap();
  await b.locator('#operators-record-button').waitFor();
  await take(b,a,false);
  await a.keyboard.press('KeyP');
  await both(()=>window.nisSchoolRoom().operators.result?.targetReached);
  const seats = await Promise.all(pages.map(page=>page.evaluate(()=>window.nisSchoolRoom().screeningSeat)));
  assert.deepEqual(seats,['seat.305.01','seat.305.02']);
  await shot(a,'selection');
  await a.locator('#operators-clip-2').click();
  await both(()=>window.nisSchoolRoom().operators.view?.clip===2);
  assert.deepEqual((await op(a)).view,(await op(b)).view);
  await a.waitForTimeout(1650);
  await Promise.all([shot(a,'screen'),shot(b,'screen-guest')]);
  await a.mouse.move(480,305);
  await a.mouse.down();
  await a.mouse.move(720,315,{steps:8});
  await a.mouse.up();
  await a.waitForTimeout(150);
  await shot(a,'turned');
  await a.locator('#operators-face-screen').click();
  await a.waitForTimeout(180);
  await shot(a,'centred');
  const swipe = await b.context().newCDPSession(b);
  for (const [type,x] of [['touchStart',450],['touchMove',380],['touchMove',310],['touchEnd',0]]) {
    await swipe.send('Input.dispatchTouchEvent',{type,touchPoints:x ? [{x,y:195}] : []});
  }
  await b.waitForTimeout(180);
  await shot(b,'turned-touch');
  await b.locator('#operators-face-screen').tap();
  await b.waitForTimeout(180);
  await shot(b,'return-touch');
  await a.locator('#operators-rematch-button').click();
  await both(()=>window.nisSchoolRoom().round===2 && window.nisSchoolRoom().operators?.takeCount===0);
  assert.deepEqual(errors,[]);
  console.log('Both viewers, seats, take, clean rematch OK');
} catch(error) {
  console.error(errors.slice(0,4));
  for (const page of pages) console.error(await page.evaluate(()=>[document.pointerLockElement?.tagName,
    document.querySelector('#operators-hud')?.innerText.slice(0,300)]).catch(()=>null));
  await Promise.all(pages.map((page,i)=>shot(page,'failure-'+i).catch(()=>{})));
  throw error;
} finally { await browser.close(); }
