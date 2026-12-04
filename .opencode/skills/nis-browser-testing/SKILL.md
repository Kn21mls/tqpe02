---
name: nis-browser-testing
description: Браузерное тестирование NIS Files — Playwright сценарии, мультиконтекст, мобильная эмуляция, WebGL, pointer lock, скриншоты, CI. Используй для автоматизированных проверок геймплея.
---

# nis-browser-testing — Браузерное тестирование

## Настройка (уже готово в worktree)
```bash
# Playwright 1.65.2 установлен
npx playwright install chromium firefox webkit  # chromium-1255, firefox-1572, webkit-2388

# Конфиг: playwright.config.js (projects: chromium, firefox, webkit, mobile-chrome, mobile-safari)
# webServer: python3 server.py --port 8080 (reuseExistingServer: true)
```

**Известная проблема:** Firefox headless на этом macOS не запускается (ошибка профиля). Использовать Chromium, WebKit, мобильные эмуляции.

## Селекторы и состояния UI (для тестов)

### Лобби (index.html → dist/index.html)
```js
// Режимы
'#mode-free'       // Свободная игра (активна по умолчанию)
'#mode-hunt'       // Охота
'#mode-chaos'      // Хаос (locked до сетевого доступа)
'#mode-seek'       // Прятки (locked)
'#mode-operators'  // Операторы (locked)

// Кнопки
'#start-solo'      // Начать игру (соло)
'#create-room'     // Создать комнату
'#join-room-submit'// Подключиться по коду
'#room-code'       // input для кода (pattern: [A-F0-9]{10})

// Статусы (data-state атрибут)
'#room-status'     // room-waiting, room-connected, room-lan-ready, etc.
'#room-roster'     // список игроков в комнате
```

### Игровой экран (#tour)
```js
'#tour'                    // скрыт до входа (hidden attr)
'#viewport'                // canvas (renderer.domElement)
'#load-meter'              // progress загрузки
'#loading-tip'             // текст подсказки
'#resume'                  // кнопка "Продолжить" (после загрузки)
'#leave'                   // Выход в лобби
'#place-name'              // название локации
'#stamina'                 // progress bar выносливости (hidden в Free)
'#solo-status'             // output: throws/best/last (Free)
'#hunt-use'                // кнопка задания (hold E) — Hunt
'#hunt-ability'            // кнопка способности (Q) — Hunt
'#use-door'                // кнопка двери (touch)
'#throw-plane'             // самолётик (Free)
'#touch-emote'             // эмоция (touch)
'#pad #joystick'           // виртуальный джойстик (touch)
```

### HUD (создаётся динамически в tour.js → createHud)
```js
'.hud-readout'      // статус соло
'.hud-tasks'        // список задач (Hunt/Chaos)
'.hud-proximity'    // индикатор близости (Seek)
'.hud-role'         // роль: student/monitor/spectator/seeker
'.hud-timer'        // таймер раунда
'.hud-results'      // модалка результатов
```

## Типичные сценарии

### 1. Соло Free — полный цикл
```js
// test-free.spec.js
test('Free solo: enter, throw plane, emote, exit', async ({page}) => {
  await page.goto('/');
  await page.click('#mode-free');
  await page.click('#start-solo');
  await expect(page.locator('#tour')).not.toHaveAttribute('hidden');
  await expect(page.locator('#load-meter')).toBeHidden();  // загрузка завершена
  await page.keyboard.press('G');  // бросок самолётика
  await page.keyboard.press('B');  // эмоция
  await page.click('#leave');
  await expect(page.locator('#game-lobby')).not.toHaveAttribute('hidden');
});
```

### 2. Соло Hunt — задания и результат
```js
// test-hunt-solo.spec.js
test('Hunt solo: complete panels, win', async ({page}) => {
  await page.goto('/');
  await page.click('#mode-hunt');
  await page.click('#start-solo');
  await expect(page.locator('#tour')).not.toHaveAttribute('hidden');
  // Ждём HUD задач
  await expect(page.locator('.hud-tasks')).toBeVisible();
  // Находим панель (нужен game-controls для взаимодействия)
  // Удержание E: pointerdown/up на #hunt-use
  // ...
  await expect(page.locator('.hud-results')).toBeVisible();
});
```

### 3. Мультиконтекст (2 игрока LAN)
```js
// test-lan-2p.spec.js
test('LAN 2 players: create room, join, start hunt', async ({browser}) => {
  const ctx1 = await browser.newContext({viewport: {width: 1280, height: 720}});
  const ctx2 = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
  const p1 = await ctx1.newPage();
  const p2 = await ctx2.newPage();
  
  await p1.goto('/');
  await p1.click('#mode-hunt');
  await p1.click('#create-room');
  await expect(p1.locator('#room-invite-code')).toBeVisible();
  const code = await p1.locator('#room-invite-code').textContent();
  
  await p2.goto(`/?room=${code}`);
  await p2.click('#join-room-submit');
  await expect(p2.locator('#room-status')).toHaveAttribute('data-state', 'room-connected');
  
  // Хост запускает
  await p1.click('#enter-lan');
  // ... проверка входа обоих в игру
});
```

### 4. Мобильная эмуляция (touch, pointer lock)
```js
// В playwright.config.js: mobile-chrome (Pixel 5), mobile-safari (iPhone 12)
// Touch actions:
await page.tap('#hunt-use');           // тап (не hold)
await page.locator('#hunt-use').dispatchEvent('pointerdown'); // для hold
await page.waitForTimeout(2100);
await page.locator('#hunt-use').dispatchEvent('pointerup');

// Джойстик: drag на #pad #joystick
await page.locator('#pad #joystick').dragTo(page.locator('#pad #joystick'), {targetPosition: {x: 50, y: 50}});
```

### 5. WebGL / pointer lock проверки
```js
// Проверка что canvas отрисовывает
const canvas = page.locator('#viewport canvas');
await expect(canvas).toBeVisible();
const webgl = await canvas.evaluate(el => {
  const gl = el.getContext('webgl2') || el.getContext('webgl');
  return !!gl;
});
expect(webgl).toBe(true);

// Pointer lock (desktop)
await page.locator('#viewport').click();
await page.waitForTimeout(100);
const hasLock = await page.evaluate(() => document.pointerLockElement === document.querySelector('#viewport canvas'));
expect(hasLock).toBe(true);
```

## Команды
```bash
# Все проекты
npx playwright test

# Только Chromium (быстрее)
npx playwright test --project=chromium

# Мобильные
npx playwright test --project=mobile-chrome --project=mobile-safari

# С trace при падении (уже в config: trace: 'on-first-retry')
npx playwright show-trace test-results/.../trace.zip

# Скриншоты при падении (screenshot: 'only-on-failure')
```

## CI интеграция (.github/workflows/verify.yml)
```yaml
# Добавить job browser-test:
browser-test:
  runs-on: ubuntu-latest
  timeout-minutes: 10
  steps:
    - uses: actions/checkout@v4
    - uses: actions/setup-node@v4
      with: {node-version: 22, cache: npm}
    - run: npm ci
    - run: npm run build
    - run: npx playwright install --with-deps chromium
    - run: npx playwright test --project=chromium
```

## Интеграция
- `nis-gameplay-design` — сценарии из правил режимов.
- `nis-multiplayer-testing` — сетевые сценарии, переподключение, миграция хоста.
- `nis-threejs-performance` — замеры FPS/памяти через `page.evaluate(() => performance.memory)`.
- `nis-quality-gate` — автоматические гейты в CI.

## Не делать
- ❌ Использовать `page.waitForTimeout` как основной способ ожидания — использовать `waitForSelector`, `waitForFunction`.
- ❌ Тестировать Firefox headless на macOS локально — он не работает, в CI может работать.
- ❌ Зависеть от точных пикселей — UI может меняться (Claude), тестировать семантику (role, aria, data-state).