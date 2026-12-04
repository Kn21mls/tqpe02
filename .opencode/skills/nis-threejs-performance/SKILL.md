---
name: nis-threejs-performance
description: Оптимизация Three.js в NIS Files — FPS, память, загрузка, GPU, бандл. Используй при профилировании, снижении качества, стриминге секторов, анализе бандла.
---

# nis-threejs-performance — Производительность Three.js

## Текущие бюджеты (PERFORMANCE.md, DEEP_PLAN §73)

| Метрика | Слабый ноутбук/телефон | Средний ноутбук | Мощный ПК |
|---|---|---|---|
| **Кадр (p95)** | ≤33.3 мс (30 FPS) | ≤16.7 мс (60 FPS) | ≤8.3 мс (120 FPS) |
| **Загрузка (холодная)** | ≤20 с | ≤15 с | ≤10 с |
| **Загрузка (тёплая)** | ≤5 с | ≤3 с | ≤2 с |
| **Память (JS heap)** | ≤256 МБ | ≤384 МБ | ≤512 МБ |
| **Стриминг сектора** | ≤2 МБ, ≤50 мс пауза | ≤2 МБ, ≤30 мс | ≤1 МБ, ≤10 мс |

## Текущее состояние (база 3 декабря)
- **app.js**: 72 КБ, **tour.js**: 698 КБ (основной чанк), **chunks**: 4.5 КБ
- **GLB карты**: 13 МБ → gzip 8.3 МБ
- **SwiftShader (headless)**: 11.5 с до live-view (холодный), 7.5 с (тёплый)
- **JS heap**: ~72 МБ в точке измерения
- **Трианглы**: ~5.4 М за окно замера (headless, нерепрезентативно)

## Файлы для оптимизации
| Файл | Что оптимизировать |
|---|---|
| `tour.js` | Render loop, frustum culling, LOD, instancing, material count |
| `interior.js` | `lightInterior` (запечённые карты), `loadSurfaceTextures`, `finishSurfaces` |
| `school-map.js` | Стриминг секторов, приоритизация коллизии спавна, кэш по хешу |
| `hunt.js` / `hall-monitor.js` | ИИ только в зоне видимости, частота обновлений |
| `esbuild` config (package.json) | Code splitting, tree shaking, minify, legal-comments=eof |

## Типичные задачи

### 1. Профилирование в браузере (встроенный OpenCode Browser)
```js
// CPU profile
await tools.browser.cpu.start({ tabID });
// ... взаимодействие ...
const { files } = await tools.browser.cpu.stop({ tabID });
await tools.browser.cpu.analyze({ tabID, fileID: files[0].id, limit: 50 });

// Trace (Performance panel)
await tools.browser.trace.start({ tabID, durationMs: 10000 });
await tools.browser.reload({ tabID });
const { files } = await tools.browser.trace.stop({ tabID });
await tools.browser.trace.analyze({ tabID, fileID: files[0].id });

// Heap snapshot
await tools.browser.heap.snapshot({ tabID });
// ... действия ...
await tools.browser.heap.snapshot({ tabID });
await tools.browser.heap.compare({ tabID, before: file1, after: file2 });
```

### 2. Lighthouse аудит
```js
await tools.browser.lighthouse({ tabID });
// Возвращает scores: performance, accessibility, best-practices, SEO
```

### 3. Качество профилей (prefs.quality в app.js)
```js
// tour.js: renderer.setPixelRatio({low: 0.65, medium: 1, high: 1.5}[prefs.quality])
// interior.js: setInteriorQuality(level) — тени, постэффекты, дальность ИИ
```
**4 профиля:** low/medium/high/ultra. При падении FPS → авто-снижение (RULE-69).

### 4. Стриминг секторов (планируется)
- Загружать коллизию спавна + сектор спавна → соседние по дверям/скорости.
- `school-map.js` уже имеет `loadSchoolMap()` с манифестом. Нужно добавить `loadSector(id)`.

### 5. Анализ бандла
```bash
# esbuild уже делает splitting: chunks/tour.js, chunks/chunk.js
# Проверить дубликаты:
npx esbuild --analyze app.js mod.js --bundle --format=esm --outdir=dist
```

## Команды
```bash
# Сборка с отчётом размеров
npm run build

# Проверка карты (включает размер GLB)
npm run check:map

# Playwright + performance marks
npx playwright test test-perf.spec.js --project=chromium  # создать при необходимости
```

## Интеграция
- `nis-browser-testing` — автоматические замеры на мобильных/desktop.
- `nis-game-physics` — BVH, коллизии, draw calls.
- `nis-blender-pipeline` — LOD, упрощение геометрии, gltfpack параметры.
- `nis-quality-gate` — пороги приёмки (p50/p95 кадр, память, загрузка).

## Не делать
- ❌ Увеличивать бандл без нужды (Three.js уже tree-shaken).
- ❌ Отключать `three-mesh-bvh` — критично для 13 МБ сцены.
- ❌ Ломать кэш по хешу (school-map.json.version).
- ❌ Игнорировать `prefers-reduced-motion` (доступность).