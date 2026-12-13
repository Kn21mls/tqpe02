import {test,expect} from '@playwright/test';

const entry=new URL('/?localProgress=1#play',process.env.NIS_TEST_ORIGIN || 'http://127.0.0.1:8080');
test.use({viewport:{width:480,height:380},deviceScaleFactor:1});
test('ordinary touch paper plane input earns device XP that survives reload', async ({page},testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-chrome' || !['localhost','127.0.0.1'].includes(entry.hostname), 'emulated touch controls with read-only local heading check');
  test.setTimeout(200_000);
  const errors=[];
  page.on('pageerror',err=>{ errors.push(err.message); console.error('page error:',err.message); });
  await page.addInitScript(()=>localStorage.setItem('tapeSettings',JSON.stringify({quality:'potato',effects:false,'touch-look':'stick'})));
  const score=page.locator('#basket-score'), firstEntry=page.locator('#start-solo');
  const read=()=>page.evaluate(()=>localStorage.getItem('nis-local-earned-v1:first-glide'));
  async function enter(reload=false) {
    if (!reload) await page.goto(entry.href,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>typeof document.querySelector('#start-solo')?.onclick==='function');
    await firstEntry.tap();
    await page.waitForSelector('#tour.live-view',{timeout:120_000});
  }
  await enter();
  await expect(score).toContainText('уровень 1 · 0 XP');
  expect(await read()).toBeNull();
  const cdp=await page.context().newCDPSession(page);
  const look=page.locator('#look-stick');
  await expect(look).toBeVisible();
  const lookBox=await look.boundingBox();
  const cameraYaw=()=>page.evaluate(()=>window.nisScene().camera.rotation.y);
  const beforeYaw=await cameraYaw();
  const turnSince=async()=>{
    const current=await cameraYaw();
    return Math.atan2(Math.sin(current-beforeYaw),Math.cos(current-beforeYaw));
  };
  // Turn left into open air with the real mobile right thumb stick, not a staged camera.
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[
    {x:lookBox.x+lookBox.width*.14,y:lookBox.y+lookBox.height*.5,id:1},
  ]});
  try { await expect.poll(turnSince,{timeout:20_000}).toBeGreaterThan(.30); }
  finally { await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}); }
  console.log('straightened plane heading',await turnSince());
  await page.locator('#item-select').tap();
  await expect(page.locator('#item-wheel')).toBeVisible();
  await page.getByRole('button',{name:'Бумажный самолётик'}).tap();
  await expect(page.locator('#held-prop')).toHaveText('Бумажный самолётик');
  const use=page.locator('#item-use');
  await expect(use).toBeVisible();
  const bounds=await use.boundingBox();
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
  try { await expect(score).toContainText('10 XP',{timeout:35_000}); }
  finally { console.log('plane distance HUD:',await page.locator('#solo-status').innerText()); }
  const lines=await page.locator('#solo-status b').allTextContents();
  expect(Number.parseFloat(lines[1].replace(',','.'))).toBeGreaterThanOrEqual(1);

  await expect(score).toContainText('Первый полёт');
  await expect(score).toContainText('Пилот');
  const stamp=await read();
  expect(Number(stamp)).toBeGreaterThan(0);
  console.log('earned receipt confirmed before restart',await score.textContent());
  // An ordinary exit halts the old WebGL loop before a hard document reload.
  await page.locator('#game-menu').tap();
  await page.locator('[data-pause="leave"]').tap();
  await firstEntry.waitFor({state:'visible'});
  console.log('left Free Play before hard reload');
  await page.reload({waitUntil:'commit',timeout:25_000});
  await expect.poll(read,{timeout:15_000}).toBe(stamp);
  console.log('receipt unchanged across hard reload');
  await enter(true);
  await expect(score).toContainText('уровень 1 · 10 XP');
  await expect(score).toContainText('Пилот');
  expect(await read()).toBe(stamp);
  console.log('reopened device title and XP',await score.textContent());
  expect(errors).toEqual([]);
});
