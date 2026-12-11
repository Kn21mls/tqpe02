# Опциональная упаковка меток посадки

По умолчанию `export_scene.py` и `update_scene.ps1` не меняются и не добавляют метки. Команды ниже создают кандидат локально, не меняя исходник карты, `dist`, манифест или pin. Они нужны для подготовленного в Blender авторского `Empty` со свойствами **`nis_id=seat.<зона>.<номер>`** и **`nis_pose=sit-chair|sit-sofa|sit-bench`**. Поместите метку у настоящего сиденья, направьте локальную −Z по взгляду, проверьте положение при включённых модификаторах и привязках. Если имя самого объекта начинается на `seat.`, оно должно совпадать с ID. Имена без `nis_id` не экспортируются.

```sh
mkdir -p build
# Из того же .blend, что и обычная геометрия:
blender -b SchoolAnchored.blend --python-exit-code 2 -P tools/map_anchors.py -- export-seat-anchors build/seat-anchors.json
blender -b SchoolAnchored.blend --python-exit-code 2 -P tools/export_scene.py -- build/school-raw.glb
npx --no-install gltfpack -i build/school-raw.glb -o build/school-packed.glb -km -vpf -cc -mi
# Если используется compress_scene_textures.py, закончить WebP до этой команды
# и передать её результат вместо school-packed.glb:
node tools/embed_seat_anchors.mjs build/school-packed.glb build/seat-anchors.json build/school-with-seats.glb
node tools/audit_seats.mjs build/school-with-seats.glb
node tools/school_map.js check build/school-with-seats.glb build/spawns.json
```

Для последней команды предварительно извлеките `build/spawns.json` штатным `map_anchors.py -- export`. Если есть настоящий кабинет 305, отдельно извлеките `operators-review.json` через `export-review` и передайте четвёртым аргументом после `check`, GLB и спавнов. Хеш и проверка должны относиться к **окончательному** GLB с метками. Команды генерации sidecar и добавления меток требуют новых путей и не перезаписывают файлы.

Метки добавляются **после** всех оптимизаций: проверенный gltfpack 0.25 с `-ke` без `-kn` удаляет Empty, а `-kn` сохраняет именованные узлы ценой оптимизаций объединения/инстансинга. Последний шаг меняет только JSON-чанк и поля длины в заголовке GLB; бинарные чанки, модели и материалы остаются неизменными. В активную сцену попадают только валидные метки; из объекта Blender берутся мировая позиция, поворот и два разрешённых свойства. В Three идентификатор нужно читать из `node.userData.nis_id`: GLTFLoader может убрать точки из имени узла. Масштаб, произвольные заметки, посторонние Empty и скрытая геометрия не копируются. Привязка Blender к родителю учтена в исходных мировых координатах, но не экспортируется как живая связь с переносимой мебелью.

Проверьте, что у `audit_seats` нет `anchors.invalid`, а `anchors.valid` совпадает с ведомостью. Эта процедура не включает посадку и не проверяет просветы, привязку места к перемещаемому объекту или многопользовательскую занятость. ID корней мебели/створок и группировку деталей этот opt-in не добавляет. Ни 305, ни новый GLB не считаются принятыми до обычного ревью карты и игры.
