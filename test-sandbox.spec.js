import {test, expect} from '@playwright/test';
import {openMenu} from './menu-helpers.js';

const entry = new URL('/?debug=1#play', process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080');
const gameUrl = entry.href;
const localReview = ['localhost', '127.0.0.1'].includes(entry.hostname);

// G10/G11/G13 smoke: free play boots the physics sandbox with a bounded set of
// rigid bodies, locker covers near the spawn, and the sandbox inputs stay stable.
test('free play boots the physics sandbox, covers and plane record', async ({page}, testInfo) => {
  test.skip(testInfo.project.name.startsWith('mobile'), 'desktop keyboard smoke');
  test.setTimeout(240000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => {
    localStorage.setItem('tapeSettings', JSON.stringify({quality: 'low', effects: false}));
    localStorage.setItem('nis-basketball-record', '4');
  });
  await page.goto(gameUrl);
  await page.waitForFunction(() => typeof document.querySelector('#start-solo')?.onclick === 'function');
  await openMenu(page, 'menu-play');
  await page.click('#start-solo');
  await page.waitForSelector('#tour.live-view', {timeout: 120000});
  await page.waitForSelector('#viewport canvas', {timeout: 120000});
  await page.waitForFunction(() => window.__nisDebug?.()?.cells > 0, null, {timeout: 120000});
  const stats = await page.evaluate(() => window.__nisDebug());
  expect(stats.bodies).toBeGreaterThan(0);
  expect(stats.furniture).toBeLessThanOrEqual(160);
  expect(stats.awake + stats.sleeping + stats.frozen).toBe(stats.bodies);
  expect(stats.cells).toBeGreaterThan(0);
  expect(stats.cover).toBeGreaterThan(0);
  await expect(page.locator('#basket-score')).toHaveText('Баскетбол: 0 (рекорд 4)');
  expect(stats.awakeFurniture).toBe(0);

  await page.locator('#viewport canvas').click({position: {x: 40, y: 80}});
  await page.keyboard.down('KeyQ');
  await expect(page.locator('#item-wheel')).toBeVisible();
  await expect(page.locator('.item-wheel-option')).toHaveCount(8);
  await page.keyboard.press('ArrowRight');
  await testInfo.attach('item-wheel-desktop', {body: await page.screenshot(), contentType: 'image/png'});
  await page.keyboard.up('KeyQ');
  await expect(page.locator('#held-prop')).toHaveText('Бумажный самолётик');
  await page.mouse.down();
  await expect(page.locator('#throw-meter')).toBeVisible();
  await page.waitForFunction(() => document.querySelector('#throw-meter').value > .24);
  await page.mouse.up();
  await expect(page.locator('#throw-meter')).toBeHidden();
  await expect.poll(async () => {
    const rows = await page.locator('#solo-status b').allTextContents();
    return rows.length >= 3 ? Number.parseFloat(rows[1].replace(',', '.')) : 0;
  }, {timeout: 45000}).toBeGreaterThan(.2);

  // Positioning instrumentation is restricted to the local development server.
  if (localReview) {
    await page.evaluate(() => {
      const spot = window.nisCovers()[0];
      const {camera} = window.nisScene();
      camera.position.copy(spot.entry);
      camera.lookAt(spot.threshold);
      camera.updateMatrixWorld(true);
    });
    await expect(page.locator('#interact-text')).toContainText('Спрятаться');
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => window.__nisDebug().hidden);
    expect(await page.evaluate(() => window.nisScene().camera.position.distanceTo(window.nisCovers()[0].inside))).toBeLessThan(.001);
    await testInfo.attach('locker-interior', {body: await page.screenshot(), contentType: 'image/png'});
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => !window.__nisDebug().hidden && window.nisScene().camera.near === .1);
  }
  const after = await page.evaluate(() => window.__nisDebug());
  expect(after.furniture).toBeLessThanOrEqual(160);
  expect(errors).toEqual([]);
});

test('touch free play uses the item wheel and a single contextual throw button', async ({page}, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('mobile'), 'touch layout only');
  test.setTimeout(240000);
  await page.addInitScript(() => localStorage.setItem('tapeSettings', JSON.stringify({quality: 'low', effects: false})));
  await page.goto(gameUrl);
  await page.waitForFunction(() => typeof document.querySelector('#start-solo')?.onclick === 'function');
  await openMenu(page, 'menu-play');
  await page.tap('#start-solo');
  await page.waitForSelector('#tour.live-view', {timeout: 120000});
  await page.waitForFunction(() => window.__nisDebug?.()?.bodies > 0, null, {timeout: 120000});
  await expect(page.locator('#item-use')).toBeHidden();
  await page.tap('#item-select');
  await expect(page.locator('#item-wheel')).toBeVisible();
  await testInfo.attach('item-wheel-mobile', {body: await page.screenshot(), contentType: 'image/png'});
  await page.getByRole('button', {name:'Теннисный мяч'}).tap();
  await expect(page.locator('#item-wheel')).toBeHidden();
  await expect(page.locator('#held-prop')).toHaveText('Теннисный мяч');
  const button = page.locator('#item-use');
  await expect(button).toBeVisible();
  const box = await button.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(page.locator('#throw-meter')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('#throw-meter')).toBeHidden();
  await expect(page.locator('#pad')).toBeVisible();
});

test('a chair, sofa and classroom desk keep their components on the school map', async ({page}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium' || !localReview, 'local map review hooks');
  test.setTimeout(180000);
  await page.addInitScript(() => localStorage.setItem('tapeSettings', JSON.stringify({quality: 'low', effects: false})));
  await page.goto(gameUrl);
  await page.waitForFunction(() => typeof document.querySelector('#start-solo')?.onclick === 'function');
  await openMenu(page, 'menu-play');
  await page.click('#start-solo');
  await page.waitForFunction(() => window.__nisDebug?.()?.cells > 0, null, {timeout: 120000});
  await page.locator('#viewport canvas').click({position: {x: 40, y: 80}});

  async function aimAtFurniture(family) {
    return page.evaluate(kind => {
      const candidates = window.nisFurniture().entries
        .filter(item => item.parts > 1 && (kind === 'sofa' ? item.name === 'leather_green' :
          kind === 'chair' ? /chair_beech/.test(item.name) :
          item.parts === 5 && item.min.y < .1 && item.centre.x > 123 && item.centre.x < 125));
      for (const {id, centre, min, max} of candidates) {
        for (const [x, z] of [[min.x - .4, centre.z], [max.x + .4, centre.z], [centre.x, min.z - .4], [centre.x, max.z + .4]]) {
          // Diagnostic placement only; the grip, directional movement and release below are real input.
          window.nisFurnitureAim([x, min.y + 1.62, z], [centre.x, centre.y, centre.z]);
          if (window.nisFurniture().aimed === id) return id;
        }
      }
      return -1;
    }, family);
  }
  async function expectWhole(id) {
    const parts = await page.evaluate(item => {
      const {visual, parts} = window.nisFurniture().entries[item];
      return {expected: parts, actual: visual?.children.length,
        aligned: visual?.children.every(child => child.position.lengthSq() === 0)};
    }, id);
    expect(parts.actual).toBe(parts.expected);
    expect(parts.aligned).toBe(true);
  }

  const sofa = await aimAtFurniture('sofa');
  expect(sofa).toBeGreaterThanOrEqual(0);
  const sofaPose = () => page.evaluate(id => {
    const {visual} = window.nisFurniture().entries[id];
    return [visual.position.x, visual.position.z];
  }, sofa);
  await page.mouse.down();
  await expect(page.locator('#held-prop')).toBeVisible();
  const start = await sofaPose();
  await page.waitForTimeout(650);
  const idle = await sofaPose();
  expect(Math.hypot(idle[0] - start[0], idle[1] - start[1])).toBeLessThan(.08);
  await page.keyboard.down('KeyW');
  await expect.poll(async () => {
    const [x, z] = await sofaPose();
    return Math.hypot(x - idle[0], z - idle[1]);
  }, {timeout: 10000}).toBeGreaterThan(.15);
  await page.keyboard.up('KeyW');
  await page.mouse.up();
  await expect(page.locator('#held-prop')).toBeHidden();

  await expectWhole(sofa);

  const chair = await aimAtFurniture('chair');
  expect(chair).toBeGreaterThanOrEqual(0);
  await page.keyboard.press('KeyE');
  await expect(page.locator('#held-prop')).toBeHidden();
  await page.mouse.down();
  // The chair starts upside down on a desk. Look up after grabbing to
  // clear the tabletop before charging, as a player would in the room.
  await page.evaluate(() => {
    const {camera} = window.nisScene();
    const forward = camera.getWorldDirection(camera.position.clone());
    forward.y = 0;
    window.nisFurnitureAim(camera.position.toArray(), forward.normalize().add(camera.position).toArray());
  });
  await expect(page.locator('#held-prop')).toBeVisible();
  await expect(page.locator('#held-prop')).toHaveText('стул');
  await expect(page.locator('#throw-meter')).toBeHidden();
  await page.mouse.up();
  await expect(page.locator('#held-prop')).toHaveText('стул');
  await page.mouse.down();
  await expect(page.locator('#throw-meter')).toBeVisible();
  await page.waitForFunction(() => document.querySelector('#throw-meter').value > .4);
  await page.mouse.up();
  await expect(page.locator('#held-prop')).toBeHidden();
  await expectWhole(chair);

  const desk = await aimAtFurniture('desk');
  expect(desk).toBeGreaterThanOrEqual(0);
  // This desk weighs 24 kg. Its grip ends on mouseup, so check the live
  // label while pushing instead of reading a hidden chip from a prior frame.
  await page.mouse.down();
  await expect(page.locator('#held-prop')).toBeVisible();
  await expect(page.locator('#held-prop')).toHaveText('стол');
  await expect(page.locator('#throw-meter')).toBeHidden();
  await page.mouse.up();
  await expect(page.locator('#held-prop')).toBeHidden();
  await expect(page.locator('#throw-meter')).toBeHidden();
  await expectWhole(desk);
});

test('solo Hall Monitor Hunt uses the shared locker interaction', async ({page}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium' || !localReview, 'local map review hooks');
  test.setTimeout(180000);
  await page.addInitScript(() => localStorage.setItem('tapeSettings', JSON.stringify({quality: 'low', effects: false})));
  await page.goto(gameUrl);
  await page.waitForFunction(() => typeof document.querySelector('#start-solo')?.onclick === 'function');
  await openMenu(page, 'menu-play');
  await page.click('#mode-hunt');
  await openMenu(page, 'menu-play');
  await page.click('#start-solo');
  await page.waitForFunction(() => window.__nisDebug?.()?.cover > 0, null, {timeout: 120000});
  await page.locator('#viewport canvas').click({position: {x: 40, y: 80}});
  await page.evaluate(() => {
    const {camera} = window.nisScene();
    const spot = window.nisCovers()[0];
    camera.position.copy(spot.entry);
    camera.lookAt(spot.threshold);
    camera.updateMatrixWorld(true);
  });
  await expect(page.locator('#interact-text')).toContainText('Спрятаться');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__nisDebug().hidden);
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => !window.__nisDebug().hidden && window.nisScene().camera.near === .1);
});

test('walks up onto the school landing and runs back down without jumping', async ({page}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium' || !localReview, 'local map review hooks');
  test.setTimeout(120000);
  await page.addInitScript(() => localStorage.setItem('tapeSettings', JSON.stringify({quality: 'low', effects: false})));
  await page.goto(gameUrl);
  await page.waitForFunction(() => typeof document.querySelector('#start-solo')?.onclick === 'function');
  await openMenu(page, 'menu-play');
  await page.click('#start-solo');
  await page.waitForFunction(() => window.__nisDebug?.()?.cells > 0);
  await page.locator('#viewport canvas').click({position: {x: 40, y: 80}});

  async function place(x, floor, yaw) {
    await page.evaluate(async ({x, floor, yaw}) => {
      const map = await fetch('/school-map.json').then(response => response.json());
      const spawn = map.spawns.find(item => item.id === map.defaultSpawnId);
      const spawnYaw = Math.atan2(-spawn.direction[0], -spawn.direction[2]);
      window.nisShot(spawn.id, yaw - spawnYaw);
      window.nisScene().camera.position.set(x, floor + 1.62, 31.57);
    }, {x, floor, yaw});
  }

  await place(57.368, 3.46142578125, -Math.PI / 2);
  await page.keyboard.down('KeyW');
  try {
    await page.waitForFunction(() => {
      const {x, y} = window.nisScene().camera.position;
      return x > 58 && y > 5.20 && y < 5.24;
    }, null, {timeout: 5000});
  } finally {
    await page.keyboard.up('KeyW');
  }

  await place(58.12, 3.60009765625, Math.PI / 2);
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  try {
    await page.waitForFunction(() => {
      const {x, y} = window.nisScene().camera.position;
      // Past the second step: a runner used to stop dead at the first one.
      return x < 57 && y < 4.95 && y > 4;
    }, null, {timeout: 5000});
  } finally {
    await page.keyboard.up('KeyW');
    await page.keyboard.up('ShiftLeft');
  }

  // The last riser alone does not exercise the reversed double-sided
  // treads in the middle of this diagonal flight. Traverse all eight.
  await page.evaluate(() => window.nisFurnitureAim([55.65, 4.1121875, 29.55], [57.7, 5.22, 31.6]));
  for (const direction of [1, -1]) {
    if (direction === -1) {
      await page.evaluate(() => {
        const {position} = window.nisScene().camera;
        window.nisFurnitureAim(position.toArray(), [position.x - 2, position.y - 1, position.z - 2]);
      });
    }
    await page.keyboard.down('KeyW');
    try {
      await page.waitForFunction(dir => {
        const {x, y} = window.nisScene().camera.position;
        return dir > 0 ? x > 57.86 && Math.abs(y - 5.22) < .03 : x < 55.82 && Math.abs(y - 4.112) < .03;
      }, direction, {timeout: 6000});
    } finally {
      await page.keyboard.up('KeyW');
    }
  }
});

test('mouse sensitivity is numeric, persistent and resettable', async ({page}) => {
  await page.goto(gameUrl);
  const sensitivity = page.locator('#sensitivity');
  const readout = page.locator('#sensitivity-value');
  await page.evaluate(() => document.querySelector('#settings').click());
  await expect(sensitivity).toHaveValue('100');
  await sensitivity.press('End');
  await expect(readout).toHaveText('250%');
  await page.reload();
  await page.evaluate(() => document.querySelector('#settings').click());
  await expect(sensitivity).toHaveValue('250');
  await page.locator('#sensitivity-reset').click();
  await expect(readout).toHaveText('100%');
  expect(await page.evaluate(() => JSON.parse(localStorage.tapeSettings).sensitivity)).toBe(100);
});

for (const witnessed of [true, false]) {
  test(`a ${witnessed ? 'witnessed' : 'concealed'} locker entry in solo Hunt`, async ({page}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium' || !localReview, 'local map review hooks');
    test.setTimeout(120000);
    await page.addInitScript(() => localStorage.setItem('tapeSettings',
      JSON.stringify({quality: 'low', effects: false, 'reduced-capture': true})));
    await page.goto(gameUrl);
    await page.waitForFunction(() => typeof document.querySelector('#start-solo')?.onclick === 'function');
    await openMenu(page, 'menu-play');
    await page.click('#mode-hunt');
    await openMenu(page, 'menu-play');
    await page.click('#start-solo');
    await page.waitForFunction(() => window.__nisDebug?.()?.cells > 0);
    await page.locator('#viewport canvas').click({position: {x: 40, y: 80}});
    // Wait for the live round, then position the existing actors at a real locker.
    await expect(page.locator('.hud-phase')).toContainText('До конца', {timeout: 25000});
    const id = await page.evaluate(seen => {
      const {camera} = window.nisScene(), monitor = window.nisHallMonitor();
      const spot = window.nisCovers()[0];
      const outward = spot.entry.clone().sub(spot.threshold).setY(0).normalize();
      monitor.position.copy(spot.entry).addScaledVector(outward, .63);
      monitor.position.y -= 1.62;
      monitor.rotation.y = Math.atan2(outward.x, outward.z) + (seen ? 0 : Math.PI);
      camera.position.copy(spot.entry);
      camera.lookAt(spot.threshold);
      camera.updateMatrixWorld(true);
      return spot.id;
    }, witnessed);
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => window.__nisDebug().hidden);
    if (witnessed) {
      await expect.poll(() => page.evaluate(() => window.nisCapture())).toEqual({progress: 1, cover: id, gentle: true});
      await expect(page.locator('.hud-results-panel')).toBeVisible();
    } else {
      await page.waitForTimeout(800);
      expect(await page.evaluate(() => window.nisCapture())).toBeNull();
      expect(await page.evaluate(() => window.__nisDebug().hidden)).toBe(true);
    }
  });
}

test('the Unknown Student appears at the edge of the school view and steps behind cover under a direct look', async ({page}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium' || !localReview, 'local map review hooks');
  test.setTimeout(300000);
  await page.setViewportSize({width: 1280, height: 720});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.addInitScript(() => {
    localStorage.setItem('tapeSettings', JSON.stringify({quality: 'low', effects: false}));
  });
  // Seed only the local director. No forced appearance or accelerated clock:
  // first opportunity at ~112 active seconds instead of the old 45s floor.
  const url = new URL('/index.html?debug=1&presenceQA=1&presenceSeed=31#play', entry);
  await page.goto(url.href);
  await page.waitForFunction(() => typeof document.querySelector('#start-solo')?.onclick === 'function');
  await openMenu(page, 'menu-play');
  await page.click('#start-solo');
  await page.waitForFunction(() => !!window.nisObserver?.(), null, {timeout:120000});
  const result = await page.evaluate(() => new Promise((resolve, reject) => {
    // A view with physical cover beside the initial sighting, not a
    // forced spawn. Keep the ordinary atrium position and live clock.
    const from = window.nisScene().camera.position.toArray();
    window.nisFurnitureAim(from, [from[0], from[1], from[2] - 1]);
    const start = performance.now();
    const observe = () => {
      const observer = window.nisObserver(), {camera} = window.nisScene();
      const seconds = (performance.now() - start) / 1000;
      if (seconds > 150) return reject(new Error('no submitted glimpse in seeded window'));
      if (!observer.visible) return requestAnimationFrame(observe);
      if (seconds < 90) return reject(new Error('unexpected early encounter'));
      if (!window.nisPresenceQA('seen')) return requestAnimationFrame(observe);
      const face = observer.position.clone();
      face.y += 1.28;
      const projected = face.clone().project(camera);
      window.nisFurnitureAim(camera.position.toArray(), face.toArray());
      resolve({edge:Math.abs(projected.x), seconds, start:observer.position.toArray()});
    };
    observe();
  }));
  expect(result.seconds).toBeGreaterThanOrEqual(90);
  expect(result.edge).toBeGreaterThanOrEqual(.70);
  expect(result.edge).toBeLessThanOrEqual(.94);
  await page.waitForFunction(() => !window.nisObserver().visible, null, {timeout: 2500});
  const travel = await page.evaluate(start => {
    const end = window.nisObserver().position;
    return end.distanceTo(end.clone().fromArray(start));
  }, result.start);
  expect(travel).toBeGreaterThan(.18);
});

test('the loading plane runs while the school download is pending', async ({page}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium' || !localReview, 'local Chromium');
  test.setTimeout(120000);
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  // The whole school, its transport parts, or the first pack of a fast start.
  await page.route(/\/maps\/(.*\.glb|start-.*\/pack0)/, async route => {
    await pending;
    await route.continue();
  });
  await page.goto(gameUrl);
  await openMenu(page, 'menu-play');
  await page.click('#start-solo');
  const plane = page.locator('#loading-plane');
  try {
    await expect(plane).toBeVisible();
    await expect(page.locator('#load-meter')).toBeVisible();
    await page.keyboard.press('Space');
    await expect(plane).toContainText('Счёт 0');
    await expect(plane).toContainText('Повторить');
    await plane.click();
    await expect(plane).not.toContainText('Повторить');
  } finally { release(); }
  await expect(page.locator('#tour')).toHaveClass(/live-view/, {timeout: 90000});
  await expect(plane).toBeHidden();
});
