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

### Three.js Free Play on NIS v101

The public Free Play entry uses `dist/room-305/school-v101.json`.
Its source is `NIS_v101.blend` (SHA-256
`e266a99ad47fd95ef6f72b077a43b92ef09813a3c1b8b16d9bd29df22f470565`).
The current room authority keeps its RC07 manifest and collision assets.

```sh
mkdir -p build
blender -b --factory-startup /path/to/NIS_v101.blend --python-exit-code 2 -P tools/export-v101.py -- build/school-v101-raw.glb
npx gltfpack -i build/school-v101-raw.glb -o build/school-v101.glb -km -vp 18 -vpf -cc -mi
node tools/build-v101-map.mjs build/school-v101.glb
node tools/bake-school-field.mjs --v101
npm run build
npm run check:dist
```

The export excludes packed reference photos and the floor-plan display.
Ship the manifest, matching parts in `preview-assets/v101/` and the baked field together.

For the v101 texture stream, regenerate the pinned mips with
`python3 tools/export-map-stream-mips.py --v101` (Pillow required).
`npm run build` emits the manifest digest if it needs updating. Review the
output and update the v101 source and index digests in `streaming-plan.js`
when shipping new geometry or changed stream inputs.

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
