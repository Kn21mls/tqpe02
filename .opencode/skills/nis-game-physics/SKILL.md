---
name: nis-game-physics
description: Игровая физика NIS Files — коллизии, BVH, двери, предметы, управление, взаимодействия. Используй при работе с движением, столкновениями, ragdoll, подбрасыванием предметов, дверными механиками.
---

# nis-game-physics — Игровая физика NIS Files

## Контекст
- **Движок:** Three.js 0.171 + `three-mesh-bvh` 0.8.3 для ускорения лучей.
- **Коллизии:** статическая школа (BVH на геометрии) + динамические двери (`DoorSwings` в `doors.js`) + игрок (капсула, луч вниз для пола).
- **Нет физического движка** (PhysX/Havok/Ammo) — вся физика своя, легкая, детерминированная.
- **Tick rate:** логика ~30 Гц, снимки 10-15 Гц, интерполяция на клиенте (DEEP_PLAN §57).

## Ключевые файлы
| Файл | Ответственность |
|---|---|
| `tour.js` | Основной игровой цикл: `frame(dt)`, движение, прыжок, присед, полёт, pointer lock |
| `doors.js` | `DoorSwings`, `installDoors`, `roomDoorKeys` — поиск дверей по материалам, петли, состояния |
| `player-legs.js` | Визуальные ноги от первого лица, IK, присед, шаги |
| `school-map.js` | `hit(origin, dir, maxDist)` — луч против BVH школы, возвращает точку/нормаль/объект |
| `interior.js` | `lightInterior`, `loadSurfaceTextures`, `finishSurfaces` — запечённый свет, материалы |
| `arena-collision.js` | Экспорт коллизий арены для Workers (без WASM) |
| `hunt-arena.js` | `buildHuntArena(floorPoint, hit)` — зона Охоты вокруг точки спавна |
| `game-controls.js` | Клавиши/тач: `keys`, `touchStick`, `localizeControls` |

## Типичные задачи

### 1. Движение игрока (tour.js)
```js
// tour.js ~line 780-850 — frame(dt) с move/look/jump/crouch
const moveSpeed = usesStamina() ? 4.5 : 5.0;  // м/с
const sprintMul = 1.6;
const crouchMul = 0.6;
const jumpVelocity = 5.2;
const gravity = 19.6;  // 2g для быстрой посадки

// Капсула игрока: луч вниз + сфера по бокам
function hit(origin, dir, maxDist) { ... }  // из school-map.js
```
**Важно:** `usesStamina()` возвращает `true` для solo/hunt/multiplayer.arena — в Free выносливости нет.

### 2. Двери (doors.js)
```js
// Поиск дверей по материалам 'door_oak' / 'door_glass'
function installDoors(scene, {extended}) {
  scene.traverse(obj => {
    if (obj.isMesh && (obj.material?.name?.includes('door_oak') || obj.material?.name?.includes('door_glass'))) {
      // создаёт DoorSwings с пивотом на краю створки
    }
  });
}

// DoorSwings API
doorSwings.setOpen(hinge, true, instant);  // instant=true при реконнекте
doorSwings.getOpen(hinge);
```
**108 дверей** в текущем GLB (включая новое крыло). Ручки прикреплены к петле с учётом исходных трансформаций.

### 3. Полёт самолётика (solo.js)
```js
// solo.js: throwPlane(position, direction) → локальный полёт 5с, гравитация 1.8
// remotePlane(id, position, direction) → синхронизация в MP (Free)
```
**MP:** в `tour.js` `remoteSnapshot` синхронизирует `openDoors` (ревизия) и полёты самолётиков.

### 4. Ragdoll / перенос предметов (планируется в фазе 7 DEEP_PLAN)
- Gravity Gun, баррикады, мебель из сцены.
- Лимит тел: проверять `scene.traverse` count, сброс сцены при выходе.

## Команды проверки
```bash
# Коллизии и карта
npm run check:map
node tools/check_arena_collision.js

# Тесты физики/дверей/движения
node --test test/doors.test.js
node --test test/hunt.test.js      # включает движение Дежурного
node --test test/lan-room.test.js  # синхронизация дверей

# Blender экспорт коллизий
npm run build:arena
```

## Интеграция
- `nis-threejs-performance` — BVH, LOD, draw calls, память.
- `nis-blender-pipeline` — экспорт дверей, коллизий, навигации.
- `nis-browser-testing` — автоматизированные проверки движения/дверей.

## Не делать
- ❌ Подключать тяжелые физические движки (Ammo/PhysX) — бюджет 0₸, размер бандла.
- ❌ Менять поиск дверей по материалам без обновления Blender-пайплайна.
- ❌ Ломать детерминизм: одинаковый seed → одинаковый результат (для реплеев/реконнекта).