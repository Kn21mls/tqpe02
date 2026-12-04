---
name: nis-multiplayer-testing
description: Мультиплеер тестирование NIS Files — синхронизация, задержки, переподключение, миграция хоста, LAN vs Workers, квоты. Используй для проверки сетевых режимов.
---

# nis-multiplayer-testing — Мультиплеер тестирование

## Архитектура транспорта
| Транспорт | Файлы | Статус |
|---|---|---|
| **LAN (WebSocket)** | `tools/lan-server.js`, `lan-room.js`, `room-hub.js`, `room-socket.js` | ✅ Работает, 12 игроков |
| **Workers (Durable Objects)** | `internet/worker.js`, `internet/wrangler*.toml`, `room-service.json` | ✅ Деплоен, проверен локально |
| **WebRTC (legacy, 2 игрока)** | `multiplayer.js`, `api/_rooms.js` | 🚧 Только прогулка на двоих |

**Единые правила:** `room-arena.js` используется и LAN, и Workers. `room-snapshots.js` кодирует персональные снимки.

## Ключевые инварианты (NETWORK_ADR.md)
- **Протокол v1** — сообщения: `pose`, `command`, `snapshot`, `event`. Версия отделена от карты/приложения.
- **Авторитет сервера** — валидация роли, фазы, дистанции, таймера. Клиенты шлют намерения.
- **Персональные снимки** — `snapshotFor(playerId)` скрывает позиции прячущихся/зрителей.
- **Переподключение** — `reconnectToken` в `room-hub.js`, grace period для миграции хоста.
- **Квоты Workers Free** — 100k запросов/сутки, 13k GB-s. ~12 запросов/с на 12 игроков → лимит комнат.

## Тестовые сценарии (уже в unit-тестах)

### 1. Комната 12 игроков (test/rooms.test.js)
```js
// "12 players can join, migrate lobby ownership and recover their own session"
// Проверяет: вход 12, смена владельца лобби, восстановление сессии, закрытие пустой комнаты
```

### 2. Миграция хоста во время раунда
```js
// "ownership transfers across loading, an active round and results without replaying a start"
// Проверяет: передача хоста в фазах loading/round/results, сохранение роли/таймера/счёта
```

### 3. Переподключение с билетом
```js
// "a slow guest keeps their slot when reconnecting during the loading phase"
// "a replacement socket keeps the same slot and late close cannot displace it"
// Проверяет: reconnectToken, сохранение слота, защита от displacing
```

### 4. Разные режимы параллельно
```js
// "Different Worker rooms run Hunt on 12, Chaos on 2, Seek on 2 simultaneously"
// Проверяет: изоляция комнат, разные режимы в разных Durable Objects
```

### 5. Чужая версия карты
```js
// "13th client with different map version rejected"
// Проверяет: проверка mapVersion при входе
```

## Команды для ручной проверки

### LAN (локально)
```bash
# Терминал 1: LAN сервер
npm run lan -- --open  # порт 4682, room-service.json: modes hunt/chaos/seek

# Терминал 2: клиент 1 (браузер)
# Открыть http://127.0.0.1:4682/ → создать комнату → отправить код

# Терминал 3: клиент 2 (браузер/телефон в той же Wi-Fi)
# Открыть http://<IP-компьютера>:4682/?room=<CODE>
```

### Workers (локальный workerd)
```bash
# Терминал 1: LAN сайт (для лобби/QR)
NIS_LAN_PORT=4691 node tools/lan-server.js

# Терминал 2: workerd
npx wrangler@4.170.0 dev --local --config internet/wrangler.toml --ip 127.0.0.1 --port 4692 --persist-to /tmp/nis-worker

# Терминал 3: проба
node internet/probe.mjs  # 2 WebSocket клиента, реальная карта, восстановление роли
```

### Публичный Workers (деплоен)
```bash
# room-service.json указывает на:
# wss://nis-files-rooms.nis-files-game.workers.dev/socket
# modes: ["hunt", "chaos", "seek"]
# Проверка: node internet/probe-production.mjs
```

## Playwright сценарии для CI

### 1. Два контекста в одной комнате
```js
// test-mp-lan.spec.js
test('LAN: two players join and start Hunt', async ({browser}) => {
  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext({isMobile: true, hasTouch: true});
  const p1 = await ctx1.newPage();
  const p2 = await ctx2.newPage();
  
  await p1.goto('http://127.0.0.1:4682/');
  await p1.click('#mode-hunt');
  await p1.click('#create-room');
  const code = await p1.locator('#room-invite-code').textContent();
  
  await p2.goto(`http://127.0.0.1:4682/?room=${code}`);
  await p2.click('#join-room-submit');
  await expect(p2.locator('#room-status')).toHaveAttribute('data-state', 'room-connected');
  
  // Хост запускает
  await p1.click('#enter-lan');
  // Оба должны попасть в #tour
  await expect(p1.locator('#tour')).not.toHaveAttribute('hidden');
  await expect(p2.locator('#tour')).not.toHaveAttribute('hidden');
  
  // Проверка синхронизации поз
  await p1.keyboard.press('ArrowUp');
  await p1.waitForTimeout(100);
  const p2Pos = await p2.evaluate(() => window.multiplayer?.students?.getAll?.()[0]?.pose);
  expect(p2Pos).toBeDefined();
});
```

### 2. Переподключение (reconnect)
```js
test('Reconnect: player reloads page and keeps role', async ({browser, page}) => {
  // ... вход в комнату, старт раунда ...
  const role = await page.evaluate(() => window.multiplayer?.game?.role);
  // Перезагрузка
  await page.reload();
  await page.waitForSelector('#tour:not([hidden])');
  const roleAfter = await page.evaluate(() => window.multiplayer?.game?.role);
  expect(roleAfter).toBe(role);
});
```

### 3. Миграция хоста (закрытие вкладки хоста)
```js
test('Host migration: second player becomes host', async ({browser}) => {
  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext();
  const p1 = await ctx1.newPage(); // хост
  const p2 = await ctx2.newPage(); // гость
  
  // ... вход, старт раунда ...
  // Закрываем вкладку хоста
  await ctx1.close();
  // p2 должен остаться в игре, стать хостом (owner в snapshot)
  await p2.waitForTimeout(2000); // grace period
  const isOwner = await p2.evaluate(() => window.roomSnapshot?.owner === window.roomSelf);
  expect(isOwner).toBe(true);
});
```

## Замеры производительности (NETWORK_ADR.md §32)

| Игроков | PeerJS RTT p95 | Worker RTT p95 | Worker KiB/с на участника |
|---|---|---|---|
| 2 | 7.3 мс | 8.0 мс | 10.09 |
| 4 | 3.2 мс | 4.4 мс | 11.18 |
| 8 | 4.4 мс | 6.7 мс | 13.32 |
| 12 | 4.5 мс | 9.3 мс | 15.50 |

**Worker доставляет ~19 снимков/с** (PeerJS ~20). Цель: p95 RTT < 50 мс на реальных сетях.

## Проверка квот (NETWORK_ADR.md §45)
- 12 игроков × 20 входящих/с = 12 расчётных запросов/с к Durable Objects.
- Бесплатный лимит 100k запросов/сутки → ~28.9 комнато-часов.
- Записи (persist каждые 2с) → 1800 записей/комната/час → лимит 100k/сутки.
- **Мониторинг:** логировать `requests`, `storage`, `cpu` в `internet/worker.js`.

## Интеграция
- `nis-browser-testing` — Playwright мультиконтекст.
- `nis-gameplay-design` — правила режимов для проверки синхронизации.
- `nis-quality-gate` — гейты: 2/4/8/12 игроков, разные сети, переподключение.

## Не делать
- ❌ Тестировать только на localhost — обязательны разные сети (Wi-Fi + сотовая).
- ❌ Игнорировать квоты Workers Free — при превышении отклоняет операции.
- ❌ Дублировать логику в `multiplayer.js` — использовать `room-arena.js`.
- ❌ Слать скрытые позиции всем — `snapshotFor` обязателен.