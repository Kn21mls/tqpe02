import {test,expect} from '@playwright/test';

const entry=new URL('/?localProgress=1#play',process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080');
test('ordinary touch paper plane input earns device XP that survives reload', async ({page},testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-chrome', 'emulated touch item menu and throw control');
  test.setTimeout(200_000);
  const errors=[];
  page.on('pageerror',err=>{ errors.push(err.message); console.error('page error:',err.message); });
  await page.addInitScript(()=>localStorage.setItem('tapeSettings',JSON.stringify({quality:'potato',effects:false})));
  const score=page.locator('#basket-score'), firstEntry=page.locator('#start-solo');
  const read=()=>page.evaluate(()=>localStorage.getItem('nis-local-earned-v1:first-glide'));
  async function enter(reload=false) {
    if (reload) await page.reload({waitUntil:'domcontentloaded'});
    else await page.goto(entry.href,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>typeof document.querySelector('#start-solo')?.onclick==='function');
    await firstEntry.tap();
    await page.waitForSelector('#tour.live-view',{timeout:120_000});
  }
  await enter();
  await expect(score).toContainText('уровень 1 · 0 XP');
  expect(await read()).toBeNull();
  await page.locator('#item-select').tap();
  await expect(page.locator('#item-wheel')).toBeVisible();
  await page.getByRole('button',{name:'Бумажный самолётик'}).tap();
  await expect(page.locator('#held-prop')).toHaveText('Бумажный самолётик');
  const use=page.locator('#item-use');
  await expect(use).toBeVisible();
  const bounds=await use.boundingBox();
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[
    {x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2,id:1},
  ]});
  try {
    await expect(page.locator('#throw-meter')).toBeVisible();
    await page.waitForFunction(()=>document.querySelector('#throw-meter').value >= 1);
  } finally {
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }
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
