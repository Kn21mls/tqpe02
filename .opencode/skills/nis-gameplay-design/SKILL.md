---
name: nis-gameplay-design
description: Геймдизайн NIS Files — игровые циклы, баланс режимов, реиграбельность, интеграция AI как механики. Используй при проектировании новых режимов, балансировке Охоты/Хаоса/Пряток, дизайне песочницы.
---

# nis-gameplay-design — Геймдизайн NIS Files

## Контекст проекта
- **Пять режимов:** Free (соло), Hunt (соло+MP), Chaos (MP), Seek (MP), Operators (MP).
- **Референсы:** Garry's Mod (песочница/физика), P.T. (психологическое напряжение), Dead by Daylight (асимметрия), Lethal Company (кооператив), Backrooms (лиминальность), Content Warning (Операторы).
- **Жёсткие правила:** RULE-01…RULE-18 в `docs/NIS_FILES_CODEX_GOAL.md` §2. В частности: Free — только соло без NPC (RULE-03), никаких скримеров (RULE-06), Операторы обязательны с финалом в 305 (RULE-08,09), бюджет 0₸ (RULE-13).

## Файлы, которыми оперирует скилл
| Файл | Роль |
|---|---|
| `game-modes.js` | Каталог режимов: ID, названия, вместимость, `solo`/`multiplayer` флаги |
| `hunt-rules.js` | Константы баланса Охоты: `lidSeconds`, `rushSpeed`, `listenRange`, `panelQuota`, `chaseSpeed` |
| `hunt-round.js` | Соло-цикл Охоты: фазы, таймер, условия победы/поражения |
| `room-arena.js` | MP-правила всех режимов: `createArenaRoomRules`, валидация команд, snapshotFor |
| `hall-monitor.js` | ИИ Дежурного: патруль, погоня, «Прислушаться», состояния |
| `hunt-panels.js` / `hunt-arena.js` | Спавн щитков, проверка достижимости, последовательность переключателей |
| `solo.js` | Free-цикл: самолётики, эмоции, неизвестный ученик |
| `game-copy.js` / `hud-copy.js` | Тексты правил, подсказок, HUD (RU/EN) |

## Типичные задачи

### 1. Баланс Охоты
```js
// hunt-rules.js — менять только константы, не логику
export const huntRules = {
  lidSeconds: 2,           // удержание E для крышки
  lidSecondsTogether: 1,   // с напарником в 2 раза быстрее
  rushSpeed: 7.2,          // м/с, базовый 3.6 * 2
  rushDuration: 2.5,       // секунды
  rushCooldown: 15,        // секунды
  listenRange: 15,         // метры, «Прислушаться»
  listenCooldown: 20,      // секунды
  panelQuotaBase: 3,       // щитков на 2-4 игроков
  panelQuotaPer4: 1,       // +1 на каждые 4 игрока
  chaseSpeed: 5.0,         // м/с при погоне
  headStart: 10,           // секунд форы ученикам
  roundDuration: 180,      // 3 минуты
};
```
**Проверка:** `node --test test/hunt-rules.test.js` — 6 тестов покрывают лид/рывок/прослушку/квоту/первого пойманного/соло-финиш.

### 2. Добавление мини-игры в Хаос
1. Добавить тип задания в `room-arena.js` → `chaos` rules: `stations[]`, `onActivate`, `scoreFn`.
2. Клиентская часть в `app.js` → `updateLanHud` для нового типа задачи.
3. HUD в `hud.js` → `setTasks` умеет рендерить разные типы.
4. Тест в `test/rooms.test.js` → сценарий с новой мини-игрой.

### 3. Прятки — индикатор близости
- `room-arena.js` → `seek` rules: `proximityRadius = 7` (м), считает живых прячущихся в радиусе, исключая ищущего и зрителей.
- Клиент: `hud.setProximity(count)` в `app.js:374`.
- **Никаких направлений/имён** — только число (RULE-07).

### 4. Операторы — геймдизайн цикла
- Фазы: `lobby` → `recording` (2-4 игрока, камера) → `review` (кабинет 305, рассадка, синхронный просмотр) → `results` → `rematch`.
- Требования карты: метки `seat.305.01-04`, `screen.305.board` (MAP_CONTRACT.md §5).
- Механика записи: круговой буфер 3с в RAM, согласие на микрофон/мимик отдельно, без загрузки на сервер (DEEP_PLAN §55).

## Команды для проверки
```bash
# Запуск конкретных тестов геймплея
node --test test/hunt-rules.test.js
node --test test/hunt.test.js
node --test test/rooms.test.js
node --test test/lan-room.test.js

# Быстрый smoke в браузере (требует запущенный сервер)
npx playwright test test-lobby.spec.js --project=chromium
```

## Интеграция с другими скиллами
- `nis-game-physics` — коллизии, двери, ragdoll, взаимодействия.
- `nis-horror-design` — аномалии, директор, звук, лиминальность (без скримеров).
- `nis-blender-pipeline` — метки 305, спавны, зоны, навигация.
- `nis-quality-gate` — критерии готовности среза.

## Не делать
- ❌ Менять художественный дизайн (HUD визуал, цвета, шрифты) — это Claude.
- ❌ Добавлять NPC в Free (RULE-03).
- ❌ Делать скримеры/резкие звуки (RULE-06).
- ❌ Ломать кроссплей desktop↔mobile (RULE-12).
- ❌ Использовать платные сервисы (RULE-13).