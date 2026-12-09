import {chromium} from '@playwright/test';
const browser = await chromium.launch();
const host = await browser.newContext({viewport:{width:800,height:560}});
const guest = await browser.newContext({viewport:{width:800,height:560}});
for (const c of [host, guest]) await c.addInitScript(() => localStorage.setItem('tapeSettings', JSON.stringify({quality:'low',effects:false,'school-audio':false})));
const [a,b] = await Promise.all([host.newPage(), guest.newPage()]);
for (const [name,p] of [['A',a],['B',b]]) {
  p.on('console', m => { if (!/GL Driver|WebGL/.test(m.text())) console.log(name, m.type(), m.text()); });
  p.on('pageerror', e => console.log(name, 'PAGEERROR', e.message));
}
const lobby = new URL('/?debug=1#play','http://127.0.0.1:4695').href;
await Promise.all([a.goto(lobby), b.goto(lobby)]);
await a.locator('#mode-seek').click();
await a.locator('#create-room').click();
await a.locator('#tour.live-view').waitFor({timeout:90000});
const code = await a.locator('#school-room-code').textContent();
await b.locator('#room-code').fill(code);
await b.locator('#join-room-submit').click();
await b.locator('#tour.live-view').waitFor({timeout:90000});
for (const [name,p] of [['A',a],['B',b]]) await p.waitForFunction(() => window.nisRemoteStudents?.().length === 1, null, {timeout:60000});
console.log('before', await a.evaluate(() => JSON.stringify({room: window.nisSchoolRoom(), debug: window.__nisDebug?.()})));
await a.keyboard.press('KeyX');
await a.waitForTimeout(400);
console.log('after A', await a.evaluate(() => JSON.stringify({room: window.nisSchoolRoom(), debug: window.__nisDebug?.()})));
console.log('after B', await b.evaluate(() => JSON.stringify({room: window.nisSchoolRoom(), students: window.nisRemoteStudents?.()})));
await b.waitForTimeout(1500);
console.log('later B', await b.evaluate(() => JSON.stringify({students: window.nisRemoteStudents?.()})));
await browser.close();
