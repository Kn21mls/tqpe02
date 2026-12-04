# AGENTS.md — NIS Files: постоянные инструкции для автономной разработки

> Этот файл создаётся один раз в корне рабочего репозитория. Он не заменяет генеральное ТЗ (`docs/NIS_FILES_CODEX_GOAL.md`) и журнал прогресса (`docs/GOAL_PROGRESS.md`), а служит кратким навигатором для агентов.

---

## 1. Быстрый старт (для каждого нового контекста)

```bash
cd /Users/kairzhantamerlan/Documents/ChatGPT/NIS Files/Work/NIS Files Gameplay
export PATH="/opt/homebrew/opt/node@22/bin:$PATH"
git status                          # проверить ветку feature/gameplay-overhaul
git fetch origin                    # обновить refs
npm ci --no-audit --no-fund         # воспроизводимая установка
npm run check:map                   # валидация карты
npm run build                       # сборка в dist/
node --test test/*.test.js          # все 40 юнит-тестов должны пройти
```

**Проверка в браузере (Playwright):**
```bash
npx playwright test test-lobby.spec.js --project=chromium
```

---

## 2. Архитектура: файлы и ответственность

| Слой | Файлы | Не должно содержать |
|---|---|---|
| **Game core** | `hunt-round.js`, `room-arena.js`, `game-modes.js` | DOM, CSS, хостинг-специфика |
| **World/map** | `school-map.js`, `tools/school_map.js`, `doors.js`, `hunt-arena.js` | Очки режима, меню |
| **Player/Input** | `tour.js` (move/look), `game-controls.js`, `player-legs.js` | HUD-дизайн, серверные секреты |
| **Physics/Collision** | `doors.js` (BVH), `interior.js`, `arena-collision.js` | Правила конкретного режима |
| **Network** | `room-hub.js`, `room-socket.js`, `room-snapshots.js`, `lan-room.js`, `multiplayer.js`, `tools/lan-server.js`, `internet/worker.js` | Художественные эффекты |
| **Presentation** | `tour.js` (Three.js), `hud.js`, `school-audio.js`, `interior.js` | Решение о победителе |
| **Mode modules** | `solo.js`, `hunt.js`, `hall-monitor.js`, `hunt-panels.js`, `hunt-rules.js` | Прямое управление DOM |
| **Persistence** | `portal.js`, `server.py`, `api/handler.js` | Сырые голосовые записи |

**Точка входа:** `app.js` — маршрутизация лобби, режимов, загрузки, HUD, переходов. `tour.js` — WebGL-цикл, pointer lock, ввод, рендер.

---

## 3. Пять режимов — статус в коде (main@fb3a207)

| Режим | ID | Solo | Multiplayer | Статус реализации |
|---|---|---|---|---|
| Свободная игра | `free` | ✅ полноценно | 🚫 не разрешён (RULE-03) | Готово: полёт, эмоции, наблюдатель |
| Охота Дежурного | `hunt` | ✅ solo.js + hunt.js | ✅ room-arena (hunt) | Готово: задания, таймер, ИИ/игрок, результаты |
| Школьный хаос | `chaos` | ❌ нет solo | ✅ room-arena (chaos) | Базовые правила: команды, панели, очки |
| Прятки | `seek` | ❌ нет solo | ✅ room-arena (seek) | Базовые правила: фора, индикатор близости |
| Операторы | `operators` | ❌ нет solo | 🚧 только UI заготовка | **TODO** (RULE-08, RULE-09) |

**Каталог режимов:** `game-modes.js` — единая точка истины для ID, названий, вместимости, `multiplayer: true/false`, `solo: 'id'`. Лобби читает доступность из `room-service.json` → `modes[]`.

---

## 4. Критические инварианты (не ломать без ADR)

### NETWORK_ADR.md (сетевой контракт)
- **Протокол v1** — `room-socket.js`, `room-snapshots.js`: сообщения `pose`, `command`, `snapshot`, `event`. Версия протокола отделена от версии карты и приложения.
- **Авторитет сервера** — `room-arena.js` валидирует команды: роль, фаза, дистанция, таймер. Клиенты шлют намерения; сервер решает.
- **Персональные снимки** — `snapshotFor(playerId)` фильтрует скрытые позиции (прячущихся, зрителей). Нельзя слать секретные координаты всем.
- **Durable Object / LAN** — единый `room-arena.js` используется и в `tools/lan-server.js`, и в `internet/worker.js`. Не дублировать логику.
- **Переподключение** — `room-hub.js` хранит `reconnectToken`, восстанавливает роль, раунд, состояние. Grace period для миграции хоста.

### MAP_CONTRACT.md + MAP_EXPORT.md (карта)
- **Stable ID** — `nis_spawn_id`, `nis_id` на Empty в Blender. Имена мешей не являются идентификаторами.
- **v1 Manifest** — `dist/school-map.json` с `version` (хеш GLB), `spawns[]`, `geometry.url`, `geometry.hash`. `npm run check:map` валидирует хеш и точки входа.
- **Кабинет 305** — требует меток: `room.305`, `entry.305.main`, `seat.305.01…04`, `screen.305.board` (пункт 5 MAP_CONTRACT.md). Без них финал Операторов невозможен.
- **Экспорт** — `tools/export_scene.py` → `gltfpack` → `tools/school_map.js publish`. Откат = целый деплой (GLB + manifest + освещение).

### DESIGN_CONTRACT.md (интеграция с Claude)
- **События `window` c префиксом `nis:`** — `modeChanged`, `interactAvailable`, `staminaChanged`, `proximityCount`, `timer`, `tasks`, `score`, `role`, `anomalyCue`. Не читать скрытые позиции.
- **HUD** — фабрика `createHud(root, {language, onResults})` в `hud.js`. Разметку и CSS может менять Claude; обработчики и данные — Codex.
- **Touch/Pointer Lock** — джойстик (`#pad #joystick`), захват указателя на холсте (`renderer.domElement.requestPointerLock`). Не ломать мобильное управление.

---

## 5. Команды качества (Quality Gate)

```bash
# Полный цикл проверки (как в CI .github/workflows/verify.yml)
npm ci --no-audit --no-fund
npm run check:map
node --test test/*.test.js
npm run build
git diff --exit-code -- dist    # dist не должен меняться без причины

# Карта
node tools/school_map.js verify
blender -b models/SchoolWalk.blend --python-exit-code 2 -P tools/map_anchors.py -- export build/spawns.json

# LAN сервер (для ручной проверки)
npm run lan -- --open    # порт 4682, room-service.json отдаёт modes: hunt, chaos, seek

# Playwright (браузерные тесты)
npx playwright test --project=chromium
npx playwright test --project=mobile-chrome
npx playwright test --project=mobile-safari
npx playwright test --project=webkit
```

**Firefox headless** на данном macOS не запускается (ошибка профиля). Использовать Chromium, WebKit, мобильные эмуляции.

---

## 6. Правила Git и коммитов

- **Ветка:** `feature/gameplay-overhaul` (track origin/main). Не пушить в main напрямую.
- **Формат коммита:** `type(scope): краткое описание` — примеры: `fix(hunt): lid timing respects togetherAt`, `feat(operators): room305 seating anchors`, `refactor(net): unify snapshotFor across modes`.
- **Атомарность:** один логический срез = один коммит. Включая обновление `docs/GOAL_PROGRESS.md`.
- **Не трогать:** пользовательские изменения в `Work/tqpe02` (ветка `feature/solo-entry`), файлы в `NIS Files Vault/`, `Blender Audit/`, `Schematica/`, `Work/Архив до обновления/`.
- **dist/** — tracked, но обновляется только через `npm run build`. Не редактировать вручную.

---

## 7. Ограничения проекта (hard constraints)

| Ограничение | Источник |
|---|---|
| **Бюджет 0 ₸** — никаких платных сервисов, TURN, хостинга | RULE-13, NETWORK_ADR |
| **Только браузер** — LAN как dev-tool, не обязательность | RULE-12, §4 п.1 |
| **Кроссплей** — desktop + mobile в одной комнате | RULE-12 |
| **RU/EN** — все системные сообщения на обоих языках | RULE-14 |
| **Гостевой вход** — без обязательной регистрации | RULE-14 |
| **Нет скримеров** — психологический хоррор только | RULE-06, AUD-03 |
| **Нет NPC в Free** — пустая школа, только наблюдатель | RULE-03 |
| **Дизайн — Claude** — Codex делает нейтральные заглушки | RULE-10, §3.1 |
| **Карта меняется** — логика не должна зависеть от имён мешей | RULE-11, MAP_CONTRACT |
| **Не публиковать на основном сайте** без прохождения gate | §5.2, DEEP_PLAN §9 |

---

## 8. Текущий фокус: GAMEPLAY OVERHAUL

После завершения настройки окружения (этот коммит) следующим вертикальным срезам:

1. **Solo MVP polish** — движение, выносливость, двери, самолётик, наблюдатель (уже работает, нужны замеры FPS/память на телефонах).
2. **Hunt balance & polish** — `hunt-rules.js` (lidSeconds, rush, listen), `hall-monitor.js` (AI pathfinding, задач), `hunt-panels.js` (спавн щитков), результаты.
3. **Map pipeline & Room 305** — Blender CLI проверка экспорта, метки 305, `tools/school_map.js check`, CI интеграция.
4. **Network hardening** — `room-snapshots.js` (compact snapshots), переподключение, миграция хоста, квоты Workers Free.
5. **Operators foundation** — запись клипов, камера, просмотр в 305, рассадка, синхронизация воспроизведения.

Каждый срез: код → тесты → сборка → Playwright-smoke → коммит → обновление `GOAL_PROGRESS.md`.

---

## 9. Полезные алиасы (добавить в shell профиль при желании)

```bash
alias nis="cd /Users/kairzhantamerlan/Documents/ChatGPT/NIS Files/Work/NIS Files Gameplay && export PATH=\"/opt/homebrew/opt/node@22/bin:\$PATH\""
alias nis-test="nis && node --test test/*.test.js"
alias nis-build="nis && npm run build"
alias nis-check="nis && npm run check:map"
alias nis-pw="nis && npx playwright test"
alias nis-server="nis && python3 server.py --host 127.0.0.1 --port 8080"
alias nis-lan="nis && npm run lan -- --open"
alias blender="/Applications/Blender.app/Contents/MacOS/Blender"
```

---

## 10. Ссылки на основные документы (читать при необходимости)

- `docs/NIS_FILES_CODEX_GOAL.md` — генеральное ТЗ, backlog, правила, gates (A/B/M/N/O/D/L/T)
- `docs/GOAL_PROGRESS.md` — журнал выполнения с SHA, статусами, блокерами
- `docs/NETWORK_ADR.md` — сравнение транспортов, прототип Workers, квоты, замеры
- `docs/MAP_CONTRACT.md` + `docs/MAP_EXPORT.md` — контракт карты, метки 305, команды экспорта
- `docs/DESIGN_CONTRACT.md` — события для Claude, HUD, touch, интеграция
- `docs/ARCHITECTURE.md` — таблица владения частями кода
- `docs/QA.md` — матрица проверок, среды, результаты 3 декабря
- `docs/PERFORMANCE.md` — базовые замеры, бюджеты кадра/загрузки/памяти/сети
- `docs/DEEP_PLAN.md` — поэтапный план 0–9 с владельцами и критериями
- `docs/AUDIT_BASELINE.md` — исходный аудит 3 декабря, P0/P1 дефекты