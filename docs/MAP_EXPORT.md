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

### Three.js Free Play on NIS v107

Free Play, solo Hunt, Hide and Seek practice and new compatible rooms use
`dist/room-305/school-v107.json`.
Its source is `NIS_v107.blend` (SHA-256
`7247a971099a811e07b1407123719779bda5c1f4d8d56a20968571fc3a0bdf99`).
New rooms request v107 only after the Worker advertises its exact map version.
Existing invitations keep the version assigned when the room was created.

```sh
mkdir -p build
B="blender -b --factory-startup"
$B /path/to/NIS_v107.blend --python-exit-code 2 -P tools/export-v107.py -- build/raw.glb build/v107-textures build/light.blend
npx gltfpack -i build/raw.glb -o build/school-v107.glb -km -vp 18 -vpf -cc -mi
node tools/build-v107-map.mjs build/school-v107.glb
# light: floors and lamps in Cycles, then the field in the air
$B build/light.blend --python-exit-code 2 -P tools/bake_floor_cycles.py -- build/v107-light 48 --lighting-only --lean --fill-panels
$B --python-exit-code 2 -P tools/finish_v107_light.py -- build/v107-light dist/room-305/v107
node tools/bake-school-field.mjs --v107
# small pictures for the first seconds (ffmpeg, cwebp)
node tools/make-v107-mips.mjs
npm run build                       # prints the stream digest to pin in streaming-plan.js
node tools/make-v107-start-previews.mjs
node tools/build-v107-start.mjs --pin
node tools/build-round-start.mjs --v107 --pin
node tools/export_arena_collision.js --v107
node tools/build-hunt-sites.mjs --v107
npm run build && npm run check:dist
```

`tools/export-v107.py` bakes every material glTF cannot carry: pictures of
signs go to atlases by zone, floors and ceilings become repeating tiles, even
colours move to the vertices. It also puts a role in front of new names
(`floor_f2 · …`, `wall_107 · …`, `door_107 · …`): lamps, floors, blockers of
the light and doors are recognised by it. `tools/v101-material-names.json`
lists the names that already had their look in v101.

The export excludes packed reference photos and the floor-plan display.
Ship the manifest, matching parts in `preview-assets/v107/` and the light in
`dist/room-305/v107/` together. Keep the matching room collision pin,
navigation, interactions and Hunt panel sites with the same release.

### Что видно из каждой точки школы

Игра не рисует предметы, целиком закрытые стенами. Список для каждого
квадратного метра посчитан заранее и лежит в
`dist/room-305/maps/views-v1-<16 знаков sha256 геометрии>.bin.gz`,
отдельно для карты раундов и для свободной игры. Для другой геометрии файл
не подойдёт: игра нарисует всю школу, как раньше, только медленнее.

После любой правки карты посчитай его заново (около 10 минут на карту) и
удали файл прежней геометрии:

```sh
npm run build
node tools/lan-server.js --rc07 --loopback     # в другом окне терминала
node tools/build-school-views.mjs http://127.0.0.1:4683
node --test test/school-views.test.js
```

Места щитков Охоты тоже хранятся в файле: `node tools/build-hunt-sites.mjs`.
