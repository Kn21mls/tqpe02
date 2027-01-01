import {test, expect} from '@playwright/test';
import {openMenu} from './menu-helpers.js';

test('lobby switches from Free Play to the School Chaos card', async ({page}) => {
  const origin = process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080';
  const response = await page.goto(new URL('/#play', origin).href);
  expect(response?.ok()).toBe(true);

  await openMenu(page, 'menu-play');
  const free = page.locator('#mode-free');
  const chaos = page.locator('#mode-chaos');
  const solo = page.locator('#start-solo');
  await expect(free).toHaveAttribute('aria-pressed', 'true');
  await expect(solo).toBeVisible();

  await chaos.dispatchEvent('click'); // Shelved, so hidden until chosen.
  await expect(chaos).toHaveAttribute('aria-pressed', 'true');
  await expect(free).toHaveAttribute('aria-pressed', 'false');
  await expect(solo).toBeHidden();
});

test('two School Chaos players see each other crouch and jump', async ({browser}) => {
  const roomOrigin = process.env.NIS_TEST_ROOM_ORIGIN;
  test.skip(!roomOrigin, 'requires the local LAN room server');
  test.setTimeout(150000);
  const host = await browser.newContext({viewport: {width: 800, height: 600}});
  const guest = await browser.newContext({viewport: {width: 800, height: 600}});
  try {
    for (const context of [host, guest]) {
      await context.addInitScript(() => localStorage.setItem('tapeSettings',
        JSON.stringify({quality: 'low', effects: false, 'school-audio': false})));
    }
    const [a, b] = await Promise.all([host.newPage(), guest.newPage()]);
    const lobby = new URL('/#play', roomOrigin).href;
    await Promise.all([a.goto(lobby), b.goto(lobby)]);
    await openMenu(a, 'menu-create');
    await a.locator('#screen-room [data-proxy="chaos"]').dispatchEvent('click');
    await a.locator('#create-room').click();
    await expect(a.locator('#tour')).toHaveClass(/live-view/, {timeout: 60000});
    await expect(a.locator('#school-room-mode')).toHaveText('Школьный хаос');
    await expect(a.locator('#school-room .hud-phase')).toBeHidden();
    const code = await a.locator('#school-room-code').textContent();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}$/);
    await openMenu(b, 'menu-join');
    await b.locator('#room-code').fill(code);
    await b.locator('#join-room-submit').click();
    await expect(b.locator('#school-room-code')).toHaveText(code, {timeout: 60000});
    for (const page of [a, b]) {
      await expect(page.locator('#school-room-status')).toContainText(/2\/\d+/);
    }
    await expect(a.locator('#school-room-start')).toBeEnabled();
    await a.locator('#viewport canvas').click({position: {x: 45, y: 85}});
    await expect.poll(() => a.evaluate(() => Boolean(document.pointerLockElement))).toBe(true);
    await a.keyboard.press('Escape');
    await expect.poll(() => a.evaluate(() => Boolean(document.pointerLockElement))).toBe(false);
    await expect(a.locator('#pause-view')).not.toHaveAttribute('open', '');
    await a.locator('#school-room-start').click();
    await expect.poll(() => a.evaluate(() => document.pointerLockElement === document.querySelector('#viewport canvas'))).toBe(true);
    for (const page of [a, b]) {
      await page.waitForFunction(() => window.nisRemoteStudents?.()?.some(player => player.clip === 'idle'));
      await expect(page.locator('#school-room .hud-phase')).toBeVisible();
      await expect(page.locator('#school-room .hud-teams')).toBeVisible();
    }
    await a.keyboard.down('KeyC');
    await b.waitForFunction(() => window.nisRemoteStudents().some(player => player.clip === 'crouch_idle'));
    await a.keyboard.up('KeyC');
    await b.waitForFunction(() => window.nisRemoteStudents().some(player => player.clip === 'idle'));
    await b.keyboard.press('Space');
    await a.waitForFunction(() => window.nisRemoteStudents().some(player => player.clip === 'jump'));
    await a.waitForFunction(() => window.nisRemoteStudents().some(player => player.clip === 'land'));
  } finally {
    await Promise.all([host.close(), guest.close()]);
  }
});

test('one Hide and Seek host waits inside the school and copies the room code', async ({browser}) => {
  const roomOrigin = process.env.NIS_TEST_ROOM_ORIGIN;
  test.skip(!roomOrigin, 'requires the local LAN room server');
  test.setTimeout(120000);
  const context = await browser.newContext({viewport: {width: 760, height: 390}, isMobile: true, hasTouch: true, permissions: ['clipboard-read', 'clipboard-write']});
  try {
    await context.addInitScript(() => localStorage.setItem('tapeSettings',
      JSON.stringify({quality: 'low', effects: false, 'school-audio': false})));
    const page = await context.newPage();
    let unblockMap;
    const mapReady = new Promise(resolve => { unblockMap = resolve; });
    await page.route('**/maps/*.glb', async route => {
      await mapReady;
      await route.continue();
    });
    await page.goto(new URL('/?debug=1#play', roomOrigin).href);
    await page.evaluate(() => {
      const tour = document.querySelector('#tour');
      window.roomEntryStages = [];
      new MutationObserver(() => window.roomEntryStages.push(tour.dataset.loadingStage))
        .observe(tour, {attributeFilter: ['data-loading-stage']});
    });
    await openMenu(page, 'menu-play');
    await page.locator('#mode-seek').click();
    await openMenu(page, 'menu-create');
    await page.locator('#create-room').click();
    try {
      await expect(page.locator('#tour')).toHaveAttribute('data-loading-stage', 'geometry', {timeout: 15000});
      await expect(page.locator('#load-meter')).toBeVisible();
      await expect(page.locator('#school-room-code')).toBeHidden();
    } finally { unblockMap(); }
    await expect(page.locator('#tour')).toHaveClass(/live-view/, {timeout: 60000});
    expect(await page.evaluate(() => [...new Set(window.roomEntryStages)])).toEqual(['geometry', 'scene', 'arena', 'spawn']);
    const code = await page.locator('#school-room-code').textContent();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}$/);
    await page.locator('#school-room-code').click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);
    await expect(page.locator('#school-room-status')).toContainText('Ожидание игроков');
    await expect(page.locator('#school-room-status')).toContainText('1/');
    await expect(page.locator('#school-room-start')).toBeDisabled();
    await expect(page.locator('#school-room-mode')).toHaveText('Прятки');
    await expect(page.locator('#school-room .hud-phase')).toBeHidden();
    const summary = await page.locator('#school-room').boundingBox();
    expect(summary.x).toBeGreaterThanOrEqual(0);
    expect(summary.x + summary.width).toBeLessThanOrEqual(390);
    expect(Math.abs(summary.x + summary.width / 2 - 195)).toBeLessThan(2);
    expect(await page.evaluate(() => {
      const {phase, round, seconds, role} = window.nisSchoolRoom();
      return {phase, round, seconds, role: role ?? null};
    })).toEqual({phase: 'wait', round: 0, seconds: 0, role: null});
    const before = await page.evaluate(() => window.nisScene().camera.position.toArray());
    await page.keyboard.down('KeyW');
    await page.waitForFunction(start => {
      const at = window.nisScene().camera.position;
      return Math.hypot(at.x - start[0], at.z - start[2]) > .22;
    }, before);
    await page.keyboard.up('KeyW');
    await page.locator('#touch-emote').tap();
    await expect(page.locator('#school-room-code')).toHaveText(code);
  } finally {
    await context.close();
  }
});

test('both network clients run the shared prop sandbox and reset it for the round', async ({browser}) => {
  const roomOrigin = process.env.NIS_TEST_ROOM_ORIGIN;
  test.skip(!roomOrigin, 'requires the local LAN room server');
  test.setTimeout(180000);
  const host = await browser.newContext({viewport: {width: 800, height: 560}});
  const guest = await browser.newContext({viewport: {width: 800, height: 560}});
  const errors = [];
  try {
    for (const context of [host, guest]) {
      await context.addInitScript(() => localStorage.setItem('tapeSettings',
        JSON.stringify({quality: 'low', effects: false, 'school-audio': false})));
    }
    const [a, b] = await Promise.all([host.newPage(), guest.newPage()]);
    for (const page of [a, b]) page.on('pageerror', error => errors.push(error.message));
    const lobby = new URL('/?debug=1#play', roomOrigin).href;
    await Promise.all([a.goto(lobby), b.goto(lobby)]);
    await openMenu(a, 'menu-play');
    await a.locator('#mode-seek').click();
    await openMenu(a, 'menu-create');
    await a.locator('#create-room').click();
    await expect(a.locator('#tour')).toHaveClass(/live-view/, {timeout: 90000});
    const code = await a.locator('#school-room-code').textContent();
    await openMenu(b, 'menu-join');
    await b.locator('#room-code').fill(code);
    await b.locator('#join-room-submit').click();
    await expect(b.locator('#tour')).toHaveClass(/live-view/, {timeout: 90000});
    for (const page of [a, b]) {
      await page.waitForFunction(() => {
        const debug = window.__nisDebug?.();
        return debug && debug.pieces?.pieces > 50 && debug.cells > 0;
      }, null, {timeout: 60000});
      expect(await page.evaluate(() => window.nisSchoolRoom().itemReset)).toBe(0);
    }
    await expect(a.locator('#school-room-start')).toBeEnabled();
    await a.locator('#school-room-start').click();
    for (const page of [a, b]) {
      await page.waitForFunction(() => window.nisSchoolRoom().round === 1 && window.nisSchoolRoom().itemReset === 1,
        null, {timeout: 60000});
      await page.waitForFunction(() => window.__nisDebug?.().pieces?.pieces > 50, null, {timeout: 60000});
    }
    expect(errors).toEqual([]);
  } finally {
    await Promise.all([host.close(), guest.close()]);
  }
});

test('a networked fall freezes the body and both clients see it stand up', async ({browser}) => {
  const roomOrigin = process.env.NIS_TEST_ROOM_ORIGIN;
  test.skip(!roomOrigin, 'requires the local LAN room server');
  test.setTimeout(240000);
  const host = await browser.newContext({viewport: {width: 400, height: 300}});
  const guest = await browser.newContext({viewport: {width: 400, height: 300}});
  const errors = [], guestEvents = [];
  try {
    for (const context of [host, guest]) {
      await context.addInitScript(() => localStorage.setItem('tapeSettings',
        JSON.stringify({quality: 'potato', effects: false, 'school-audio': false})));
    }
    const [a, b] = await Promise.all([host.newPage(), guest.newPage()]);
    for (const page of [a, b]) page.on('pageerror', error => errors.push(error.message));
    b.on('websocket', socket => socket.on('framereceived', ({payload}) => {
      if (typeof payload !== 'string') return;
      const message = JSON.parse(payload);
      if (message.type === 'event' && ['fall', 'stand'].includes(message.action)) guestEvents.push(message);
    }));
    const lobby = new URL('/?debug=1#play', roomOrigin).href;
    await Promise.all([a.goto(lobby), b.goto(lobby)]);
    for (const page of [a, b]) { await openMenu(page, 'menu-play'); await page.locator('#mode-seek').click(); }
    await openMenu(a, 'menu-create');
    await a.locator('#create-room').click();
    await expect(a.locator('#tour')).toHaveClass(/live-view/, {timeout: 90000});
    const code = (await a.locator('#school-room-code').textContent()).trim();
    await openMenu(b, 'menu-join');
    await b.locator('#room-code').fill(code);
    await b.locator('#join-room-submit').click();
    await expect(b.locator('#tour')).toHaveClass(/live-view/, {timeout: 90000});
    for (const page of [a, b]) {
      await page.waitForFunction(() => window.__nisDebug?.().pieces?.pieces > 50 &&
        window.nisScene?.().renderer.info.render.calls > 0 &&
        window.nisRemoteStudents?.()[0]?.clip === 'idle', null, {timeout: 60000, polling: 100});
    }
    const pose = await a.evaluate(() => window.nisNetworkPose().slice(0, 3));
    const wait = (page, predicate) => page.waitForFunction(predicate, null, {timeout: 20000, polling: 100});
    await a.bringToFront();
    await a.keyboard.press('KeyX');
    await wait(a, () => window.__nisDebug().ragdoll);
    // The skinned rig falls at its joints; root tilt belongs to the old procedural rig.
    await wait(b, () => window.nisRemoteStudents().some(student => student.clip === 'fall'));
    const fallen = await b.evaluate(() => window.nisRemoteStudents()[0]);
    expect(Math.hypot(...fallen.position.map((value, axis) => value - pose[axis]))).toBeLessThan(.01);
    expect(guestEvents).toEqual([expect.objectContaining({action: 'fall', from: fallen.id})]);
    expect(Math.hypot(...guestEvents[0].feet.map((value, axis) => value - pose[axis]))).toBeLessThan(.01);
    await wait(a, () => window.__nisDebug().canStand);
    await a.keyboard.press('KeyX');
    await wait(a, () => !window.__nisDebug().ragdoll);
    await expect.poll(() => guestEvents.map(event => [event.action, event.from]), {timeout: 12000})
      .toEqual([['fall', fallen.id], ['stand', fallen.id]]);
    await wait(b, () => window.nisRemoteStudents().some(student => student.clip === 'getup'));
    await wait(b, () => window.nisRemoteStudents().every(student => student.clip === 'idle' && !student.falling));
    expect(errors).toEqual([]);
  } finally {
    await Promise.all([host.close(), guest.close()]);
  }
});

test('a locker is occupied and released on both lobby clients', async ({browser}) => {
  const roomOrigin = process.env.NIS_TEST_ROOM_ORIGIN;
  test.skip(!roomOrigin, 'requires the local LAN room server');
  // Two full physics sandboxes and dozens of accepted lobby steps need more than three minutes.
  test.setTimeout(300000);
  const [{prepareSourceArena}, {Vector3}, {createVisibility}] = await Promise.all([
    import('./tools/export_arena_collision.js'), import('three'), import('./room-arena.js'),
  ]);
  const {arena, hit, interactions} = await prepareSourceArena();
  const first = arena.first;
  const visible = createVisibility(hit);
  const height = new Vector3(0, .65, 0);
  const start = new Vector3();
  function route(spawn, spot) {
    start.fromArray(spawn);
    const node = arena.nearestNode(start);
    const entry = new Vector3().fromArray(spot.entry).add(new Vector3(0, -1.62, 0));
    const goal = arena.nearestNode(entry);
    const points = [start.clone(), node.position, ...arena.route(node, goal).map(step => step.position), entry];
    if (!points.every((point, index) => index === 0 || visible(points[index - 1].clone().add(height), point.clone().add(height)))) return null;
    return points.map(point => point.clone().setY(point.y + 1.62).toArray());
  }

  const host = await browser.newContext({viewport: {width: 800, height: 560}});
  const guest = await browser.newContext({viewport: {width: 800, height: 560}});
  try {
    for (const context of [host, guest]) {
      await context.addInitScript(() => localStorage.setItem('tapeSettings',
        JSON.stringify({quality: 'low', effects: false, 'school-audio': false})));
    }
    const [a, b] = await Promise.all([host.newPage(), guest.newPage()]);
    const lobby = new URL('/?debug=1#play', roomOrigin).href;
    await Promise.all([a.goto(lobby), b.goto(lobby)]);
    await openMenu(a, 'menu-play');
    await a.locator('#mode-seek').click();
    await openMenu(a, 'menu-create');
    await a.locator('#create-room').click();
    await expect(a.locator('#tour')).toHaveClass(/live-view/, {timeout: 60000});
    const code = await a.locator('#school-room-code').textContent();
    await openMenu(b, 'menu-join');
    await b.locator('#room-code').fill(code);
    await b.locator('#join-room-submit').click();
    await expect(b.locator('#tour')).toHaveClass(/live-view/, {timeout: 60000});
    const [fromA, fromB] = await Promise.all([a, b].map(page => page.evaluate(() => window.nisSchoolRoom().lobbySpawn)));
    const spots = [...interactions.covers].sort((left, right) =>
      first.position.distanceToSquared(new Vector3().fromArray(left.entry)) -
      first.position.distanceToSquared(new Vector3().fromArray(right.entry)));
    let spot, routeA, routeB;
    for (const candidate of spots) {
      routeA = route(fromA, candidate);
      routeB = route(fromB, candidate);
      if (routeA && routeB) { spot = candidate; break; }
    }
    expect(spot).toBeTruthy();
    // Send short acknowledged increments within the authority's base movement tolerance.
    // A larger jump depends on how long the authority went without an accepted pose.
    function walkSteps(points) {
      const out = [];
      let from = points[0];
      let index = 1;
      while (index < points.length) {
        const limit = .34;
        let best = -1;
        for (let i = index; i < points.length; i++) {
          const a = new Vector3().fromArray(from).setY(from[1] - .97);
          const b = new Vector3().fromArray(points[i]).setY(points[i][1] - .97);
          if (a.distanceTo(b) > limit || !visible(a, b)) break;
          best = i;
        }
        if (best < 0) {
          const next = points[index];
          const a = new Vector3().fromArray(from).setY(from[1] - .97);
          const b = new Vector3().fromArray(next).setY(next[1] - .97);
          const t = limit / a.distanceTo(b);
          from = from.map((value, axis) => value + (next[axis] - value) * t);
          out.push(from);
          continue;
        }
        from = points[best];
        out.push(from);
        index = best + 1;
      }
      return out;
    }
    await test.step('reach and face the same locker on both clients', async () => {
      await Promise.all([a, b].map(async (page, index) => {
        const points = walkSteps(index ? routeB : routeA);
        for (const target of points) {
          await page.evaluate(target => {
            const {camera} = window.nisScene();
            camera.position.fromArray(target);
            camera.updateMatrixWorld(true);
          }, target);
          await page.waitForFunction(([x, y, z]) => {
            const pose = window.nisNetworkPose();
            return Boolean(pose) && Math.hypot(pose[0] - x, pose[1] - (y - 1.62), pose[2] - z) < .09;
          }, target, {timeout: 20000, polling: 100});
        }
        await page.evaluate(threshold => {
          const {camera} = window.nisScene();
          camera.lookAt(...threshold);
          camera.updateMatrixWorld(true);
        }, spot.threshold);
      }));
    });
    await expect(a.locator('#interact-text')).toContainText('Спрятаться');
    await a.keyboard.press('KeyE');
    await a.waitForFunction(id => window.nisSchoolRoom().myCover === id && window.__nisDebug().hidden, spot.id, {timeout: 30000});
    await b.waitForFunction(id => window.nisSchoolRoom().busyCovers?.includes(id), spot.id, {timeout: 30000});
    await expect(b.locator('#interact-text')).toHaveText('Укрытие занято');
    await expect(a.locator('#school-room-code')).toHaveText(code);
    await a.keyboard.press('KeyE');
    await a.waitForFunction(() => !window.__nisDebug().hidden && !window.nisSchoolRoom().myCover, null, {timeout: 30000});
    await b.waitForFunction(id => !window.nisSchoolRoom().busyCovers?.includes(id), spot.id, {timeout: 30000});
  } finally {
    await Promise.all([host.close(), guest.close()]);
  }
});

test('two browser sessions receive the same authoritative throw and landing', async ({browser}) => {
  const origin = process.env.NIS_TEST_ROOM_ORIGIN;
  test.skip(!origin, 'requires a local room server');
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  try {
    const pages = await Promise.all(contexts.map(context => context.newPage()));
    await Promise.all(pages.map(page => page.goto(origin + '/school-map.json')));
    async function connect(page, code) {
      return page.evaluate(async code => {
        const map = await fetch('/school-map.json').then(response => response.json());
        const endpoint = new URL('/api/lan/socket', location.href);
        endpoint.protocol = 'ws:';
        const socket = new WebSocket(endpoint);
        window.throwProbe = {socket};
        return new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(Error('Waiting for room admission')), 10000);
          socket.onopen = () => socket.send(JSON.stringify({type: 'enter', mode: 'chaos', code, version: map.version}));
          socket.onmessage = ({data}) => {
            const frame = JSON.parse(data);
            if (frame.type === 'snapshot') window.throwProbe.game = frame.game;
            if (frame.type === 'welcome') { clearTimeout(timeout); resolve(frame.code); }
          };
          socket.onerror = reject;
        });
      }, code);
    }
    const [host, guest] = pages;
    await connect(guest, await connect(host));
    await host.waitForFunction(() => window.throwProbe.game?.lobbySpawn);
    await host.evaluate(() => {
      const {socket, game} = window.throwProbe;
      const [x, y, z] = game.lobbySpawn;
      const pose = [x, y + 1.2, z, 0, 0, 0, 1];
      socket.send(JSON.stringify({type: 'pose', pose: game.lobbySpawn}));
      socket.send(JSON.stringify({type: 'item', action: 'grab', round: 0, id: 'throw-probe', pose}));
      window.throwProbe.pose = pose;
    });
    await guest.waitForFunction(() => window.throwProbe.game?.items?.[0]?.state === 'held');
    await host.evaluate(() => {
      const {socket, pose} = window.throwProbe;
      socket.send(JSON.stringify({type: 'item', action: 'throw', round: 0, id: 'throw-probe', pose, velocity: [.8, 1.4, 0]}));
    });
    await guest.waitForFunction(() => window.throwProbe.game?.items?.[0]?.state === 'flying');
    for (const page of pages) await page.waitForFunction(() => window.throwProbe.game?.items?.[0]?.state === 'idle');
    const landings = await Promise.all(pages.map(page => page.evaluate(() => window.throwProbe.game.items[0])));
    expect(landings[0]).toEqual(landings[1]);
    expect(landings[0].owner).toBeNull();
    const start = await host.evaluate(() => window.throwProbe.pose);
    expect(landings[0].p[1]).toBeLessThan(start[1] - .15);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});
