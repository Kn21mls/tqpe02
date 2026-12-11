import {test,expect} from '@playwright/test';

const entry=new URL('/?localProgress=1#play',process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080');
test('ordinary paper plane input earns device XP that survives reload', async ({page},testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'desktop movement and item wheel');
  test.setTimeout(200_000);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.addInitScript(()=>localStorage.setItem('tapeSettings',JSON.stringify({quality:'potato',effects:false})));
  const score=page.locator('#basket-score'), firstEntry=page.locator('#start-solo');
  const read=()=>page.evaluate(()=>localStorage.getItem('nis-local-earned-v1:first-glide'));
  async function enter(reload=false) {
    if (reload) await page.reload({waitUntil:'domcontentloaded'});
    else await page.goto(entry.href,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>typeof document.querySelector('#start-solo')?.onclick==='function');
    await firstEntry.click();
    await page.waitForSelector('#tour.live-view',{timeout:120_000});
  }
  await enter();
  await expect(score).toContainText('уровень 1 · 0 XP');
  expect(await read()).toBeNull();
  await page.locator('#viewport canvas').click();
  await page.waitForFunction(()=>document.pointerLockElement != null);
  await page.keyboard.down('KeyQ');
  await expect(page.locator('#item-wheel')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.up('KeyQ');
  await expect(page.locator('#held-prop')).toHaveText('Бумажный самолётик');
  await page.mouse.down();
  await expect(page.locator('#throw-meter')).toBeVisible();
  await page.waitForFunction(()=>document.querySelector('#throw-meter').value >= .7);
  await page.mouse.up();
  await expect(page.locator('#throw-meter')).toBeHidden();
  await expect(score).toContainText('10 XP',{timeout:35_000});
  await expect(score).toContainText('Первый полёт');
  await expect(score).toContainText('Пилот');
  const stamp=await read();
  expect(Number(stamp)).toBeGreaterThan(0);
  await enter(true);
  await expect(score).toContainText('уровень 1 · 10 XP');
  await expect(score).toContainText('Пилот');
  expect(await read()).toBe(stamp);
  expect(errors).toEqual([]);
});
