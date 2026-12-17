// Two isolated, rendered Web clients using the real UI and the local rooms service.
// Usage: node godot/tests/room_web_pair.mjs <loopback URL> <out> [hunt|chaos|seek|operators]
// Optional NIS_ROOM_QA_LAYOUT=/path/to/coordinates.json overrides the 1280x720 UI map.
// See godot/ENGINE.md for the loopback service and preview commands.
import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from 'playwright';

const target = new URL(process.argv[2] ?? 'http://127.0.0.1:4690/');
assert.equal(target.hostname, '127.0.0.1');
assert.equal(target.protocol, 'http:');
assert.ok(!target.username && !target.password && !target.search && !target.hash);
assert.ok(['/', '/godot/index.html'].includes(target.pathname));
const out = resolve(process.argv[3] ?? 'build/godot/web-room-smoke');
const mode = process.argv[4] ?? 'hunt';
const pixelRatio = Number(process.env.NIS_ROOM_QA_DPR ?? '1');
assert.ok(Number.isFinite(pixelRatio) && pixelRatio>=0.5 && pixelRatio<=1,'Expected test DPR between 0.5 and 1');
const key = {hunt:'2', chaos:'3', seek:'4', operators:'5'}[mode];
assert.ok(key, 'Expected a multiplayer mode');
const authority = new URL(process.env.NIS_ROOM_QA_AUTHORITY ?? new URL('/api/lan/socket', target).href.replace(/^http:/,'ws:'));
assert.equal(authority.hostname,'127.0.0.1');
assert.equal(authority.protocol,'ws:');
assert.ok(!authority.username && !authority.password && !authority.search && !authority.hash);
assert.ok(['/api/lan/socket','/socket'].includes(authority.pathname));
const ui = {
  huntConnect:[260,241], name:[322,185], code:[322,297], host:[322,354], join:[322,409], start:[322,337],
  ...JSON.parse(process.env.NIS_ROOM_QA_LAYOUT ? await readFile(process.env.NIS_ROOM_QA_LAYOUT,'utf8') : '{}'),
};
for (const coords of Object.values(ui)) {
  assert.ok(Array.isArray(coords) && coords.length === 2 && coords.every(Number.isFinite));
  assert.ok(coords[0]>=0 && coords[0]<1280 && coords[1]>=0 && coords[1]<720);
}
await mkdir(out,{recursive:true});
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_EXECUTABLE ? {executablePath:process.env.CHROMIUM_EXECUTABLE} : {}),
  args:['--enable-gpu','--ignore-gpu-blocklist','--enable-unsafe-swiftshader',
    '--disable-background-timer-throttling','--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows','--disable-dev-shm-usage',
    ...(process.env.NIS_WEB_SOFTWARE ? ['--use-gl=angle','--use-angle=swiftshader'] : [])],
});
const started = performance.now();
const report = {mode, url:target.href, software:Boolean(process.env.NIS_WEB_SOFTWARE), pixelRatio, milestones:{}, clients:[], checks:[]};
const clients = [];
const stamp = (event) => {
  report.milestones[event] = Math.round(performance.now()-started);
  console.log('ROOM_WEB_QA', event, report.milestones[event]+'ms');
};
const parse = (data) => {
  try { return JSON.parse(typeof data === 'string' ? data : data.toString('utf8')); }
  catch { return null; }
};
function redact(value) {
  return String(value).replace(/(ticket|token)=[^&\s]+/gi,'$1=[redacted]');
}
async function waitFor(client, label, predicate, millis=20000) {
  const until = performance.now()+millis;
  while (performance.now()<until) {
    if (client.errors.length) throw new Error(client.label+': '+client.errors[0]);
    const value = predicate();
    if (value) return value;
    await sleep(50);
  }
  throw new Error(client.label+': timed out waiting for '+label+' (last phase: '+(client.snapshot?.game?.phase ?? 'no snapshot')+')');
}
const click = (client, control) => client.page.mouse.click(...ui[control],{delay:110});
async function field(client, name, value) {
  // Frames in two concurrent software-rendered windows can be far apart.
  // Let each physical input be processed before sending the next control action.
  await click(client,name);
  await client.page.waitForTimeout(550);
  await client.page.keyboard.press('Control+a',{delay:165});
  await client.page.waitForTimeout(250);
  await client.page.keyboard.type(value,{delay:210});
  await client.page.waitForTimeout(450);
}
async function shot(client, label) {
  // Screens show only temporary loopback room codes; no usable online links or admission tickets.
  await client.page.screenshot({path:resolve(out,client.label+'-'+label+'.png'),timeout:20000});
}
async function open(label) {
  const context = await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:pixelRatio,
    ...(process.env.NIS_ROOM_QA_VIDEO ? {recordVideo:{dir:resolve(out,'video'),size:{width:800,height:450}}} : {}),
  });
  const page = await context.newPage();
  const record = {label, page, context, socketOpens:0, closed:0, welcomes:0, welcome:null, snapshot:null, errors:[],
    phaseOrder:[], assetPaths:new Set(), poses:0};
  clients.push(record);
  // This instrumentation lets the test close exactly its guest's own loopback
  // WebSocket once; packet creation, reconnect and rendering stay in the game.
  await page.addInitScript(({host, path}) => {
    const NativeWebSocket = window.WebSocket;
    let roomSocket;
    window.WebSocket = class extends NativeWebSocket {
      constructor(...args) {
        super(...args);
        const url = new URL(this.url);
        if (url.hostname==='127.0.0.1' && url.host===host && url.pathname===path)
          roomSocket = this;
      }
    };
    window.qaCloseRoom = () => {
      if (roomSocket?.readyState !== NativeWebSocket.OPEN) return false;
      roomSocket.close(1000,'Loopback QA interruption');
      return true;
    };
  }, {host:authority.host, path:authority.pathname});
  page.on('pageerror', e=>record.errors.push(redact(e.message)));
  page.on('console', m=>{
    if (m.type()==='error' || /(?:SCRIPT|SHADER) ERROR:|WebGL context lost/.test(m.text()))
      record.errors.push(redact(m.text()));
  });
  page.on('response', r=> {
    if (new URL(r.url()).origin===target.origin) record.assetPaths.add(new URL(r.url()).pathname);
  });
  page.on('websocket', socket => {
    const url = new URL(socket.url());
    if (url.host!==authority.host || url.pathname!==authority.pathname) return;
    record.socketOpens++;
    socket.on('close',()=>record.closed++);
    socket.on('framesent',frame=>{
      if (parse(frame.payload)?.type==='pose') record.poses++;
    });
    socket.on('framereceived',frame=>{
      const packet = parse(frame.payload);
      if (!packet) return;
      // Ticket/payload are never retained in reports or output.
      if (packet.type==='welcome') {
        record.welcomes++;
        record.welcome = {id:packet.id,code:packet.code,mode:packet.mode};
      }
      if (packet.type==='snapshot') {
        record.snapshot = packet;
        const phase = packet.game?.phase;
        if (phase && record.phaseOrder.at(-1)!==phase) record.phaseOrder.push(phase);
      }
    });
  });
  const doc = await page.goto(target.href,{waitUntil:'domcontentloaded',timeout:90000});
  assert.ok(doc?.ok(),'Load the requested export');
  assert.equal(new URL(page.url()).origin,target.origin,'QA must not leave loopback');
  await page.locator('#status').waitFor({state:'detached',timeout:90000});
  await page.locator('canvas').waitFor({state:'visible',timeout:20000});
  await page.waitForTimeout(500);
  stamp(label+'Menu');
  return record;
}
async function lobby(client) {
  await client.page.bringToFront();
  await client.page.keyboard.press(key);
  await client.page.waitForTimeout(145);
  await client.page.keyboard.press('Enter');
  if (mode==='hunt') {
    await client.page.locator('canvas[data-nis-page="hunt"]').waitFor({state:'visible',timeout:9000});
    await click(client,'huntConnect');
  }
  await client.page.locator('canvas[data-nis-page="lobby"]').waitFor({state:'visible',timeout:9000});
  await shot(client,'lobby');
}
async function rendered(client) {
  await client.page.locator('canvas[data-nis-ready="true"],canvas[data-nis-load-error="true"]')
    .waitFor({state:'visible',timeout:100000});
  assert.equal(await client.page.locator('canvas[data-nis-load-error="true"]').count(),0,'No load failure');
  await client.page.bringToFront();
  await client.page.waitForTimeout(150);
  await shot(client,'round');
  stamp(client.label+'Rendered');
}

try {
  const host = await open('host');
  await lobby(host);
  await field(host,'name','QA Host');
  await click(host,'host');
  const room = await waitFor(host,'room creation',()=>host.welcome);
  assert.equal(room.mode,mode);
  assert.match(room.code,/^[0-9A-F]{10}$/i);
  await waitFor(host,'one-member lobby',()=>host.snapshot?.game?.phase==='wait' && host.snapshot.players?.length===1);
  await shot(host,'waiting');
  stamp('hostCreatedRoom');

  const guest = await open('guest');
  await lobby(guest);
  await field(guest,'name','QA Guest');
  await field(guest,'code',room.code);
  await shot(guest,'filled');
  await click(guest,'join');
  const joined = await waitFor(guest,'joining with the visible room code',()=>guest.welcome);
  assert.equal(joined.code,room.code);
  assert.notEqual(joined.id,room.id,'Separate admitted identities');
  for (const client of clients) {
    await waitFor(client,'two named clients in lobby',()=> {
      const names = client.snapshot?.players?.map(p=>p.name) ?? [];
      return names.includes('QA Host') && names.includes('QA Guest');
    });
    await shot(client,'paired');
  }
  report.checks.push('both players created/joined a room via UI on isolated browser contexts');
  stamp('twoInLobby');
  await host.page.bringToFront();
  await click(host,'start');
  await Promise.all(clients.map(client=>waitFor(client,'round starts',()=>
    ['loading','prep','round'].includes(client.snapshot?.game?.phase))));
  stamp('actualRoundStart');
  // Serial screenshots keep one page in foreground at a time on low-memory hosts.
  for (const client of clients) await rendered(client);
  await Promise.all(clients.map(client=>waitFor(client,'authoritative live round',()=>
    client.snapshot?.game?.phase==='round',65000)));
  for (const client of clients) {
    assert.ok([...client.assetPaths].some(path=>/\/rc07-shared-[\da-f]{64}\.pck$/.test(path)),'Shared world pack served');
    assert.ok(![...client.assetPaths].some(path=>/\/rc07-solo-[\da-f]{64}\.pck$/.test(path)),'Online did not fetch the Solo geometry pack');
  }
  report.checks.push('two real WebGL canvases became ready in the same authoritative round, shared world pack only');

  const guestTick = guest.snapshot.tick;
  await guest.page.bringToFront();
  assert.equal(await guest.page.evaluate(()=>window.qaCloseRoom()),true,'Interrupt the guest loopback socket');
  await waitFor(guest,'socket close',()=>guest.closed>=1);
  await waitFor(guest,'same guest identity on a fresh connection',()=>
    guest.socketOpens>1 && guest.welcomes>1 && guest.welcome?.id===joined.id && guest.snapshot?.tick>guestTick &&
    guest.snapshot.players?.some(p=>p.id===joined.id),20000);
  await guest.page.locator('canvas[data-nis-ready="true"]').waitFor({state:'visible',timeout:15000});
  await shot(guest,'reconnected');
  report.checks.push('guest resumed the same authoritative identity after its live socket closed');
  stamp('guestReconnected');
  for (const client of clients) assert.deepEqual(client.errors,[],client.label+' has no browser/runtime error');
  report.passed = true;
} catch (e) {
  report.passed = false;
  report.failure = redact(e.message);
  for (const client of clients) await shot(client,'failure').catch(()=>{});
  throw e;
} finally {
  for (const client of clients) {
    const {label, errors, socketOpens, closed, phaseOrder, poses} = client;
    report.clients.push({label,errors,socketOpens,closed,phaseOrder,poses});
    await client.context.close();
  }
  await browser.close();
  await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
}
