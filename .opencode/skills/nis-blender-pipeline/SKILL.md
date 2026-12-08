---
name: nis-blender-pipeline
description: Blender-пайплайн NIS Files — экспорт GLB, коллизии, манифест, метки 305, навигация, независимость игровой логики от обновлений карты. Используй при работе с картой, спавнами, дверями, зонами.
---

# nis-blender-pipeline — Blender-пайплайн

## Принцип: игра не ломается при обновлении карты
- **Stable ID** — `nis_id` / `nis_spawn_id` в Custom Properties. Имена мешей не являются ID.
- **v1 Manifest** — `dist/school-map.json` с `version` (хеш GLB), `spawns[]`, `geometry.url/hash`.
- **Экспорт** → `gltfpack` → `publish` → атомарный деплой (GLB + manifest + освещение).
- **Откат** = целый деплой предыдущей версии.

## Blender CLI (уже настроен)
```bash
blender --version  # 5.3.0
# Симлинк: /opt/homebrew/bin/blender → /Applications/Blender.app/Contents/MacOS/Blender
```

## Команды пайплайна (MAP_EXPORT.md, MAP_CONTRACT.md)

### 1. Разметка спавнов (однократно или при изменениях)
```bash
# Создать копию с метками
blender -b models/SchoolWalk.blend --python-exit-code 2 -P tools/map_anchors.py -- seed SchoolAnchored.blend

# В SchoolAnchored.blend: коллекция "NIS Spawn Markers" — Empty с nis_spawn_id, nis_spawn_name, локальная ось -Z = взгляд
# Переносить через Append, проверять положение. При перемещении/переименовании — СОХРАНЯТЬ ID.
```

### 2. Экспорт спавнов (JSON)
```bash
mkdir -p build
blender -b SchoolAnchored.blend --python-exit-code 2 -P tools/map_anchors.py -- export build/spawns.json
```

### 3. Экспорт GLB (геометрия + материалы, без света/камер/хелперов)
```bash
blender -b SchoolAnchored.blend --python-exit-code 2 -P tools/export_scene.py -- build/school-raw.glb
```

### 4. Оптимизация gltfpack
```bash
npx gltfpack -i build/school-raw.glb -o build/school.glb -km -vp 16 -cc -mi
# -km: keep materials, -vp 16: quantize position 16-bit, -cc: compress, -mi: meshopt
```

### 5. Валидация (читает GLB, проверяет хеш, опоры, зазоры, достижимость заданий Охоты)
```bash
node tools/school_map.js check build/school.glb build/spawns.json
```

### 6. Публикация (пишет GLB по адресу с хешем, обновляет манифест)
```bash
node tools/school_map.js publish build/school.glb build/spawns.json
# Коммитить: dist/school-map.json, dist/maps/school-<hash>.glb, файлы освещения
```

### 7. Проверка в CI / разработке
```bash
npm run check:map  # валидирует опубликованную пару (хеш + точки входа)
```

## Метки кабинета 305 (MAP_CONTRACT.md §5) — ОБЯЗАТЕЛЬНО для Операторов
| ID | Положение и свойства |
|---|---|
| `room.305` | Центр объёма помещения. Scale = половины размеров в метрах. Экспорт → мировые границы. |
| `entry.305.main` | Точка входа с той же высотой и запасом, что у обычного спавна. |
| `seat.305.01…04` | Якорь посадки на каждом стуле. `nis_pose` = ID позы (например `sit-chair`). |
| `screen.305.board` | Центр экранной плоскости. `nis_width`, `nis_height` в метрах. |

**Ориентация:** вход/сидения — локальная ось `-Z` = взгляд. Экран — `-Z` от плоскости к зрителям.

### Экспорт меток 305
```bash
blender -b SchoolAnchored.blend --python-exit-code 2 -P tools/map_anchors.py -- export-review build/operators-review.json
node tools/school_map.js check build/school.glb build/spawns.json build/operators-review.json
```

## Навигация (MAP_CONTRACT.md §13)
- `nav.floor.02.*` — поверхность, связи, двери, лестницы, тип агента.
- Валидатор проверяет: связность графа лестниц, путь от каждого обязательного спавна к цели при допустимых состояниях дверей.
- Тестовая карта включает дверь, лестницу, шкаф на стыке двух секторов.

## Файлы инструментов
| Файл | Назначение |
|---|---|
| `tools/map_anchors.py` | Сид/экспорт спавнов, меток 305, навигации |
| `tools/export_scene.py` | Экспорт GLB (модификаторы, без света/камер) |
| `tools/school_map.js` | check/verify/publish манифеста, загрузчик в клиенте |
| `tools/check_map_geometry.js` | `loadMapCollision` — BVH из GLB для LAN/Workers |
| `tools/export_arena_collision.js` | `npm run build:arena` — коллизии арены для Workers (без WASM) |
| `tools/bake_*.py` | Запекание света, albedo, irradiance |
| `tools/update_scene.ps1` | Полный пайплайн (PowerShell) |

## Проверка без Blender (CI / код)
- `npm run check:map` — только Node, читает опубликованные `dist/maps/*.glb` и `dist/school-map.json`.
- `tools/school_map.js` — загрузчик в клиенте (`school-map.js`), кэширует по хешу.
- `arena-collision.js` — Workers используют заранее выпеченные коллизии, не запускают WASM.

## Интеграция
- `nis-gameplay-design` — спавны, зоны Охоты/Пряток, метки 305 для финала.
- `nis-game-physics` — двери (материалы `door_oak`/`door_glass`), коллизии, навигация.
- `nis-threejs-performance` — LOD, gltfpack параметры, размер GLB.
- `nis-quality-gate` — `npm run check:map` в CI, валидация меток 305 перед релизом Операторов.

## Не делать
- ❌ Менять имена мешей в Blender без обновления `nis_id` — логика игры использует stable ID.
- ❌ Удалять метки спавнов/305 без явной замены — валидатор заблокирует публикацию.
- ❌ Экспортировать свет/камеры/хелперы в GLB — `export_scene.py` их фильтрует.
- ❌ Коммитить `build/` — только `dist/` после `publish`.
- ❌ Ломать кэш по хешу — `school-map.json.version` должен меняться при любом изменении GLB.