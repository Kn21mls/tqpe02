import assert from 'node:assert/strict';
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
const debug = [[],[]];
try {
  const [a,b] = await Promise.all([0,1].map(async index => {
    const page = await browser.newPage({viewport:{width:520,height:380}});
    page.on('pageerror', error => errors.push(error.message));
    page.on('websocket', socket => {
      socket.on('framesent', ({payload}) => {
        const message = JSON.parse(payload);
        if (message.type === 'pose') debug[index].push([Date.now(),message.pose,message.pitch,message.body]);
      });
      socket.on('framereceived', ({payload}) => {
        const message = JSON.parse(payload);
        if (message.action === 'operators-clip') debug[index].push(message.clip);
      });
    });
    await page.addInitScript(() => localStorage.setItem('tapeSettings', JSON.stringify({quality:'potato', effects:false})));
    return page;
  }));
  const entry = url.origin+'/?operators=1&debug=1#play';
  await a.goto(entry);
  await a.waitForFunction(() => !document.querySelector('#mode-operators').classList.contains('is-locked'));
  await a.locator('#create-room').click();
  await a.waitForFunction(() => /^[0-9A-F]{10}$/.test(document.querySelector('#room-invite-code').textContent.trim()));
  const code = (await a.locator('#room-invite-code').textContent()).trim();
  await a.waitForSelector('#tour.live-view', {timeout:120000});
  await b.goto(entry);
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
  await a.evaluate(other => {
    const {camera} = window.nisScene();
    const lens = camera.position.toArray();
    window.nisFurnitureAim(lens, [other[0], other[1]+.78, other[2]]);
  }, bp);
  await a.locator('#operators-record-button').click();
  await a.waitForFunction(() => window.nisSchoolRoom()?.operators?.recording);
  await b.locator('#viewport canvas').click({position:{x:40,y:240}});
  await b.waitForFunction(() => document.pointerLockElement?.tagName === 'CANVAS');
  await b.keyboard.press('Space');
  await b.waitForFunction(y => window.nisNetworkPose()?.[1] > y+.14, bp[1],{timeout:12000});
  await b.waitForFunction(y => Math.abs(window.nisNetworkPose()?.[1]-y) < .08, bp[1],{timeout:12000});
  await b.evaluate(() => document.exitPointerLock());
  await a.waitForTimeout(850);
  await a.locator('[id^=operators-offer-]').first().click({timeout:12000});
  const firstHolder = (await op(a)).holder;
  await b.bringToFront();
  await b.waitForFunction(() => window.nisSchoolRoom()?.operators?.handoff?.to, null, {timeout:12000});
  await b.keyboard.press('KeyJ');
  await a.waitForFunction(holder => window.nisSchoolRoom()?.operators?.holder !== holder, firstHolder);
  await a.locator('#operators-review-button').click();
  await a.locator('#operators-clip-1').click();
  for (const page of [a,b]) {
    await page.waitForFunction(() => window.__nisDebug?.()?.operatorsPlaybackFrames > 0);
    assert.match(await page.locator('#operators-hud output').textContent(), /^VHS 1/);
  }
  assert.deepEqual((await op(a)).view,(await op(b)).view);
  for (const page of [a,b]) assert.match(await page.locator('#operators-clip-1').textContent(), /#1 · 20 ·/);
  assert.deepEqual(errors,[]);
  console.log('PASS: two rendered browser clients, ordinary lobby, real jump/stunt capture, consent handoff, shared result and matched playback anchor; snapshot score 20 both.');
} catch(error) {
  console.error('Browser page errors:', errors);
  console.error('Pose and clip diagnostics:', JSON.stringify(debug.map(log => log.slice(-30))));
  throw error;
} finally {
  await browser.close();
}
