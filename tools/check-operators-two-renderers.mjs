import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {chromium} from '@playwright/test';

const url = new URL(process.argv[2] ?? 'http://127.0.0.1:4699');
assert.equal(url.hostname, '127.0.0.1', 'local-only playtest');
assert.equal(url.protocol, 'http:');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage',
    ...(process.env.NIS_OPERATORS_SOFTWARE === '1' ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : []),
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
});
const errors = [];
const movie = process.env.NIS_OPERATORS_VIDEO;
const phoneQa = process.env.NIS_OPERATORS_PHONE === '1';
let recorded;
const debug = [[],[]], welcomes = [[],[]], clips = [[],[]];
const emoteRun = process.env.NIS_OPERATORS_EVENT === 'emote';
const rematchOnly = process.env.NIS_OPERATORS_REMATCH_ONLY === '1';
const expected = emoteRun ? {score:12,kind:'comedy'} : {score:20,kind:'stunt'};
try {
  const [a,b] = await Promise.all([0,1].map(async index => {
    const viewport = phoneQa ? (index ? {width:540,height:360} : {width:800,height:450}) :
      movie ? {width:1120,height:680} : {width:480,height:340};
    const page = await browser.newPage({viewport,deviceScaleFactor:1, ...(phoneQa && index && {hasTouch:true}),
      ...(movie && !index && {recordVideo:{dir:movie, size:viewport}})});
    if (movie && !index) recorded = page;
    page.on('pageerror', error => errors.push(error.message));
    if (phoneQa) page.on('console', message => {
      if (/WebGLRenderer.*Shader Error|GL_INVALID_|INVALID_FRAMEBUFFER_OPERATION/.test(message.text())) errors.push(message.text());
    });
    page.on('websocket', socket => {
      socket.on('framesent', ({payload}) => {
        const message = JSON.parse(payload);
        if (message.type === 'pose') debug[index].push([Date.now(),message.pose,message.pitch,message.body]);
      });
      socket.on('framereceived', ({payload}) => {
        const message = JSON.parse(payload);
        if (message.type === 'welcome') welcomes[index].push(message.id);
        if (message.action === 'operators-clip') clips[index].push(message.clip);
      });
    });
    await page.addInitScript(() => {
      localStorage.setItem('tapeSettings', JSON.stringify({quality:'potato', effects:false}));
      const BrowserSocket = globalThis.WebSocket;
      globalThis.WebSocket = class extends BrowserSocket {
        constructor(url, protocols) {
          super(url, protocols);
          if (new URL(url).pathname.endsWith('/socket')) globalThis.__operatorsQASocket = this;
        }
      };
    });
    return page;
  }));
  const entry = url.origin+'/?debug=1';
  await a.goto(entry);
  await a.waitForFunction(() => !document.querySelector('#mode-operators').classList.contains('is-locked'));
  await a.goto(new URL('/index.html#play', a.url()).href);
  await a.locator('#mode-operators').click();
  await a.locator('#start-room').click();
  await a.locator('#create-room').click();
  await a.waitForFunction(() => /^[A-HJ-NP-Z2-9]{5}$/.test(document.querySelector('#room-invite-code').textContent.trim()));
  const code = (await a.locator('#room-invite-code').textContent()).trim();
  await a.waitForSelector('#tour.live-view', {timeout:120000});
  await b.goto(entry);
  await b.goto(new URL('/index.html?entry=join', b.url()).href);
  await b.locator('#room-code').fill(code);
  await b.locator('#join-room-submit').click();
  await b.waitForSelector('#tour.live-view', {timeout:120000});
  await a.locator('#school-room-start').click({timeout:30000});
  console.log('Both rendered authored school; started via normal room HUD.');
  const op = async page => page.evaluate(() => window.nisSchoolRoom()?.operators);
  const pose = async page => page.evaluate(() => window.nisNetworkPose());
  await Promise.all([a,b].map(page => page.waitForFunction(() => window.nisNetworkPose(),null,{timeout:30000})));
  await Promise.all([a,b].map(page => page.waitForFunction(() => window.nisSchoolRoom()?.operators?.phase === 'filming')));
  const bp = await pose(b);
  if (movie || phoneQa) {
    const host = await pose(a);
    await b.evaluate(other => {
      const {camera} = window.nisScene();
      window.nisFurnitureAim(camera.position.toArray(), [other[0],other[1]+1.62,other[2]]);
    },host);
  }
  const aim = () => a.evaluate(({other,height}) => {
    const {camera} = window.nisScene();
    const lens = camera.position.toArray();
    window.nisFurnitureAim(lens, [other[0], other[1]+height, other[2]]);
  }, {other:bp,height:emoteRun ? 1.20 : .78});
  const phone = page => page.evaluate(() => window.__nisDebug().operatorPhone);
  const watchPhone = (page, mode, view) => page.waitForFunction(({mode, view}) => {
    const state = window.__nisDebug?.()?.operatorPhone;
    return state?.state === mode && state[view] === true;
  }, {mode, view}, {polling:120});
  await aim();
  if (phoneQa) {
    await watchPhone(a, 'held', 'local');
    await watchPhone(b, 'held', 'remote');
    await a.locator('#operators-stow-button').click();
    await a.waitForFunction(() => !window.__nisDebug?.()?.operatorPhone.local);
    await b.waitForFunction(() => !window.__nisDebug?.()?.operatorPhone.remote);
    const before = await phone(a);
    await a.locator('#operators-raise-button').click();
    await watchPhone(a, 'raised', 'local');
    await watchPhone(b, 'raised', 'remote');
    await a.waitForFunction(frames => window.__nisDebug().operatorPhone.finder >= frames + 2, before.finder);
    assert.equal((await phone(a)).finderPath, 'direct-crop');
    assert.equal((await phone(a)).fallbackFrames, 0, 'landscape Potato shares the primary school render');
    if (process.env.NIS_OPERATOR_SCREENSHOT_DIR) {
      await a.screenshot({path:process.env.NIS_OPERATOR_SCREENSHOT_DIR + '/phone-local.png'});
      await b.screenshot({path:process.env.NIS_OPERATOR_SCREENSHOT_DIR + '/phone-remote.png'});
    }
  }
  if (movie) await a.waitForTimeout(800);
  if (emoteRun && !phoneQa) await a.keyboard.press('KeyV');
  else await a.locator('#operators-record-button').click();
  await a.waitForFunction(() => window.nisSchoolRoom()?.operators?.recording);
  if (rematchOnly) {
    await a.waitForFunction(() => window.nisSchoolRoom()?.operators?.recording?.elapsed >= 1800);
    await a.locator('#operators-record-button').click();
  } else {
    if (!phoneQa) {
      await b.locator('#viewport canvas').click({position:{x:32,y:245}});
      await b.waitForFunction(() => document.pointerLockElement?.tagName === 'CANVAS');
    }
    await aim();
    if (emoteRun) {
      await b.evaluate(() => { document.getElementById('emote-choice').value = 'clap'; });
      if (phoneQa) await b.locator('#touch-emote').tap();
      else await b.keyboard.press('KeyB');
    } else {
      await b.keyboard.press('Space');
      await b.waitForFunction(y => window.nisNetworkPose()?.[1] > y+.14, bp[1],{timeout:12000});
      await b.waitForFunction(y => Math.abs(window.nisNetworkPose()?.[1]-y) < .08, bp[1],{timeout:12000});
    }
    await a.waitForTimeout(movie ? 2400 : 850);
    const firstHolder = (await op(a)).holder;
    const consent = b.waitForFunction(() => window.nisSchoolRoom()?.operators?.handoff?.to, null,
      {timeout:18000,polling:50}).then(()=>phoneQa ? b.locator('#operators-accept-button').tap() : b.keyboard.press('KeyJ'));
    if (emoteRun && !phoneQa) await a.keyboard.press('KeyH');
    else await a.locator('[id^=operators-offer-]').first().click({timeout:12000});
    await consent;
    if (phoneQa) {
      await watchPhone(a, 'held', 'remote');
      await watchPhone(b, 'held', 'local');
      assert.equal((await phone(a)).local, false);
    }
    await a.waitForFunction(holder => window.nisSchoolRoom()?.operators?.holder !== holder, firstHolder);
  }
  if (emoteRun && !phoneQa) await a.keyboard.press('KeyP');
  else await a.locator('#operators-review-button').click();
  if (!rematchOnly) await b.waitForFunction(() => !document.pointerLockElement && document.getElementById('resume').hidden);
  if (movie) await a.waitForTimeout(1600);
  await a.locator('#operators-clip-1').click();
  for (const page of [a,b]) {
    await page.waitForFunction(() => window.__nisDebug?.()?.operatorsPlaybackFrames > 0);
    assert.match(await page.locator('#operators-hud output').textContent(), /^VHS 1/);
    if (phoneQa) {
      const state = await phone(page);
      assert.equal(state.local || state.remote, false, 'phone leaves the live scene for shared tape playback');
    }
  }
  assert.deepEqual((await op(a)).view,(await op(b)).view);
  if (movie) await a.waitForTimeout(clips[0][0].duration + 800);
  if (!rematchOnly) {
    for (const page of [a,b]) assert.match(await page.locator('#operators-clip-1').textContent(), new RegExp('#1 · ' + expected.score + ' ·'));
    for (const [index,list] of clips.entries()) assert.ok(list[0]?.events.some(event => event.kind === expected.kind &&
      (!emoteRun || event.animation?.id === welcomes[1][0])), 'matching reported event on peer ' + index);
    const saved = (await op(a)).view;
    await b.evaluate(() => globalThis.__operatorsQASocket.close(4000,'qa network interruption'));
    await b.waitForFunction(() => globalThis.__operatorsQASocket?.readyState === 1);
    for (let retry=0; welcomes[1].length < 2 && retry<100; retry++) await wait(50);
    assert.deepEqual(welcomes[1], [welcomes[1][0],welcomes[1][0]], 'normal reconnect keeps the same room participant');
    assert.deepEqual((await op(b)).view,saved);
  }
  if (rematchOnly || process.env.NIS_OPERATORS_REMATCH === '1') {
    for (const page of [a,b]) await page.waitForFunction(() => window.nisSchoolRoom()?.operators?.result?.teamRequesters === 2);
    assert.deepEqual((await op(a)).result,(await op(b)).result);
    assert.equal((await op(a)).result.score,rematchOnly ? 0 : expected.score);
    const first = clips[0][0];
    if (rematchOnly) assert.ok(first.frames.some(frame=>frame.camera[4] < -.25),'first take saw pitched recorder');
    await a.locator('#operators-rematch-button').click();
    for (const page of [a,b]) {
      await page.waitForFunction(() => window.nisSchoolRoom()?.round === 2 && window.nisSchoolRoom()?.operators?.phase === 'filming');
      assert.equal(await page.locator('#operators-clip-1').count(),0);
      assert.equal(await page.locator('#operators-hud output').textContent(),'');
      assert.equal(await page.locator('#operators-team-result').isHidden(),true);
      assert.equal(await page.evaluate(()=>window.__nisDebug().operatorsPlaybackFrames),0);
    }
    await a.locator('#operators-record-button').click();
    await a.waitForFunction(() => window.nisSchoolRoom()?.operators?.recording?.elapsed >= 1800);
    await a.locator('#operators-record-button').click();
    await a.locator('#operators-review-button').click();
    await a.locator('#operators-clip-1').click();
    for (const [i,page] of [a,b].entries()) {
      await page.waitForFunction(() => window.__nisDebug()?.operatorsPlaybackFrames > 0);
      assert.match(await page.locator('#operators-clip-1').textContent(),/#1 · 0 ·/);
      assert.equal((await op(page)).result.score,0);
      assert.equal(clips[i].at(-1).score,0);
      assert.deepEqual(clips[i].at(-1).events,[]);
      if (rematchOnly) assert.ok(clips[i].at(-1).frames.every(frame=>Math.abs(frame.camera[4])<.15),
        'second recorded take has new level camera path after authentic school respawn');
    }
    console.log('PASS: ordinary host Rematch starts a new round for both rendered clients, old replay removed, reused clip ID safely records and renders distinct footage.');
  }
  assert.deepEqual(errors,[]);
  if (phoneQa) console.log('PASS: phone stow/raise, live finder refresh, world model and device transfer, clean shared playback.');
  if (!rematchOnly) console.log('PASS: two rendered clients recorded '+expected.kind+' ('+expected.score+' points), consensual camera transfer, matching results/playback, ordinary socket reconnect.');
} catch(error) {
  console.error('Browser page errors:', errors);
  console.error('Pose and clip diagnostics:', JSON.stringify({poses:debug.map(log=>log.slice(-15)),events:clips.map(list=>list.map(clip=>clip.events))}));
  throw error;
} finally {
  if (recorded) {
    const video = recorded.video();
    await recorded.close();
    await video.saveAs(movie + '/operators.webm');
  }
  await browser.close();
}
