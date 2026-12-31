# Точки входа карты NIS Files

Игра, прогулка и подсказки в форме неточностей читают `dist/school-map.json`. Манифест связывает точки входа и конкретный GLB по хешу файла. Браузер кэширует модели по имени с хешем, а манифест перепроверяет при открытии страницы.

## Подготовка в Blender

Первый раз создай копию исходной карты с метками, если исходная геометрия совпадает с текущим манифестом.

```sh
blender -b models/SchoolWalk.blend --python-exit-code 2 -P tools/map_anchors.py -- seed SchoolAnchored.blend
```

На изменённой карте перенеси коллекцию **NIS Spawn Markers** из этой копии через Append и проверь положение точек. Каждый маркер — объект Empty. Его свойство `nis_spawn_id` служит постоянным идентификатором, `nis_spawn_name` задаёт подпись, локальная ось −Z задаёт направление взгляда. Маркер можно привязать к объекту помещения, чтобы он двигался вместе с ним. При перемещении или переименовании сохраняй ID. Маркеру новой точки нужен собственный ID. Экспорт использует мировые координаты объекта.

## Экспорт и проверка

`tools/update_scene.ps1` экспортирует метки вместе с процессом обновления модели, проверяет упакованный GLB и публикует локальный манифест после запекания. Для проверки одного кандидата можно вызвать скрипты отдельно из корня репозитория.

```sh
mkdir -p build
blender -b SchoolAnchored.blend --python-exit-code 2 -P tools/map_anchors.py -- export build/spawns.json
blender -b SchoolAnchored.blend --python-exit-code 2 -P tools/export_scene.py -- build/school-raw.glb
npx gltfpack -i build/school-raw.glb -o build/school.glb -km -vp 16 -cc -mi
node tools/school_map.js check build/school.glb build/spawns.json
```

После подготовки модели и сопутствующих файлов запекания запусти `node tools/school_map.js publish build/school.glb build/spawns.json`. Команда пишет GLB по адресу с хешем и обновляет манифест. Закоммить манифест и соответствующие файлы карты. `npm run check:map` проверяет опубликованную пару, включая хеш и свободное место в точке входа. Команды check и publish сравнивают ID кандидата с текущим манифестом и отклоняют удаление. Связность маршрутов между этажами требует отдельной проверки.

Для отката верни предыдущий деплой целиком, чтобы манифест, геометрия и файлы освещения соответствовали друг другу.

### Необязательный кэш навигации

После упаковки GLB можно добавить `--navigation` к `node tools/school_map.js publish <school.glb> <spawns.json> [operators-review.json]`. Экспорт сравнит все узлы, ссылки и точки задач браузерного графа с Worker-вариантом по полной геометрии и запишет отдельный `maps/nav-v1-<map-version>.json`. Этот файл не меняет GLB, хеш манифеста, сетевую версию карты или коллизии. Для проверки без публикации используйте `check ... --navigation`. `verify` пересчитает полный граф и отвергнет устаревший кэш, если файл есть; старые карты без файла остаются допустимыми.

Клиенты Охоты и сетевых режимов школы загружают кэш параллельно с картой, проверяют формат, версию, SHA геометрии и связность и при ошибке используют существующее построение. Полная проверка стен при движении остаётся локальной. При изменении алгоритма навигации обновите формат и повторите экспорт.

Та же команда `--navigation` экспортирует `maps/interactions-v1-<map-version>.json` для локальной/LAN-авторизации: описания дверей и пороги проверенных укрытий. Проверка сравнивает с полной картой. LAN использует оба sidecar при правильном SHA, а коллизии всё равно загружает из полного GLB. Открытие дверей, перемещение мебели и геометрия укрытий в браузере остаются живыми. При изменении правил нахождения дверей или укрытий обновите формат метаданных и выполните экспорт заново.

### Three.js Free Play on NIS v108

Free Play, solo Hunt, Hide and Seek practice and new compatible rooms use
`dist/room-305/school-v108.json`.
Its source is `NIS_v108.blend` (SHA-256
`b62fc6ee3fb718bca94902445d81655388ce3a1e2537a559a21f02daf56e3f7d`).
New rooms request v108 only after the Worker advertises its exact map version.
Existing invitations keep the version assigned when the room was created.

```sh
mkdir -p build
B="blender -b --factory-startup"
$B /path/to/NIS_v108.blend --python-exit-code 2 -P tools/export-v108.py -- build/raw.glb build/v108-textures build/light.blend
# what nobody can ever see goes, the rest is sorted by rooms (needs a graphics card)
export CHROME_PATH=/path/to/chrome        # only if Playwright has no Chromium of its own
node --max-old-space-size=7000 tools/cull-map.mjs build/raw.glb build/culled.glb build/cull.json 600 3
node --max-old-space-size=7000 tools/cull-map.mjs build/raw.glb build/culled.glb build/cull.json 600 4
# what lies on one plane is parted by half a millimetre, then the file is packed to a quarter of one
node --max-old-space-size=7000 tools/lift-layers.mjs build/culled.glb build/lifted.glb
npx gltfpack -i build/lifted.glb -o build/packed.glb -km -kn -vp 16 -vpf -vtf -cc
npx gltfpack -i build/lifted.glb -o build/exact.glb -km -kn -noq -cc
node --max-old-space-size=6000 tools/fine-positions.mjs build/packed.glb build/exact.glb build/school-v108.glb
node tools/build-v108-map.mjs build/school-v108.glb build/cull.json
# light: floors and lamps in Cycles, then the field in the air and the plan of the sky
$B build/light.blend --python-exit-code 2 -P tools/bake_floor_cycles.py -- build/v108-light 48 --lighting-only --lean --fill-panels
$B --python-exit-code 2 -P tools/finish_v108_light.py -- build/v108-light dist/room-305/v108
node tools/bake-school-field.mjs --v108
# small pictures for the first seconds (Python with Pillow)
python tools/make-v108-mips.py
npm run build                       # prints the stream digest to pin in streaming-plan.js
python tools/make-v108-start-previews.py
node tools/build-v108-start.mjs --pin
node tools/build-round-start.mjs --v108 --pin
node tools/export_arena_collision.js --v108
node tools/build-hunt-sites.mjs --v108
npm run build && npm run check:dist
```

`tools/export-v108.py` bakes every material glTF cannot carry: pictures of
signs go to atlases by zone, floors and ceilings become repeating tiles, even
colours move to the vertices. Shading kept in the vertices goes out as strong
as its material shows it: the tiled ceilings mix it in at 45 %. The export also
puts a role in front of new names (`floor_f2 · …`, `wall_108 · …`,
`door_108 · …`): lamps, floors, blockers of the light and doors are recognised
by it. `tools/v101-material-names.json` lists the names that already had their
look in v101.

`tools/cull-map.mjs` works in three steps. A flood fill finds the air a player
can reach on foot or in free flight, the yard included, with every door open.
The graphics card then looks around from tens of thousands of places in it and
writes the number of a triangle into every pixel: what never shows up is left
out. Marks are kept in `build/raw.glb.seen` under the triangles themselves, so
every run adds to the ones before, and after a new export only what was moved
or added has to be looked for. Stop when the printed rate of missing pixels no
longer falls. At last triangles are sorted by the rooms they are seen from,
corners that move a surface by less than 2.5 mm go, and furniture that repeats
becomes instances. Doors, lockers and loose furniture always stay whole. Doors drawn on
a wall or over a drop are listed in the manifest and do not open.

`tools/lift-layers.mjs` looks for surfaces of different paint that lie in one
plane or closer than half a millimetre: a picture on a locker, a sign on its
wall, a floor on the wall below. From afar they would show through each other
in shreds, so the upper one is lifted. `gltfpack` keeps 16 bits of a position,
which is 4 mm at the far end of the school, whatever `-vp` says; that is why
`tools/fine-positions.mjs` writes the positions again in steps of a quarter of
a millimetre.

The export excludes packed reference photos and the floor-plan display. Four
boards show a print cut out of a photograph: only that cut is written out, and
the names are listed in `PRINTS`. A surface that has lost its picture stops the
export.
Ship the manifest, matching parts in `preview-assets/v108/` and the light in
`dist/room-305/v108/` together. Keep the matching room collision pin,
navigation, interactions and Hunt panel sites with the same release.

### Что видно из каждой точки школы

Игра не рисует предметы, целиком закрытые стенами. Список посчитан заранее и
лежит в `dist/room-305/maps/views-v1-<16 знаков sha256 геометрии>.bin.gz`,
отдельно для карты раундов и для свободной игры. Мест три вида: каждый
квадратный метр пола, воздух над головами (клетки 4 м) и улица под открытым
небом (клетки 12 м, дальше один общий список). У каждого места два списка:
при закрытых дверях и при открытых. Пока все двери в поле зрения закрыты,
комнаты за ними не рисуются. Для другой геометрии файл не подойдёт: игра
нарисует всю школу, как раньше, только медленнее.

После любой правки карты посчитай его заново (около получаса на карту) и
удали файл прежней геометрии:

```sh
npm run build
node tools/lan-server.js --rc07 --loopback     # в другом окне терминала
node tools/build-school-views.mjs http://127.0.0.1:4683
node --test test/school-views.test.js
```

В конце команда смотрит по сторонам из 300 случайных точек обычным, медленным
способом и печатает, сколько пикселей потерял список.

Места щитков Охоты тоже хранятся в файле: `node tools/build-hunt-sites.mjs`.
