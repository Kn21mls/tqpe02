# Пролёт по школе для главного меню

Меню (`dist/welcome.html`, `landing.js`, `landing-flight.js`, `dist/landing.css`) не рисует школу в реальном времени.
Прокрутка листает готовые кадры, отрендеренные в Blender из карты школы. Поэтому страница лёгкая.

Исходные `.blend` в репозиторий не кладём. Нужны два файла: карта (сейчас `NIS_v102.blend`) и модель Дежурного (`Object02_Dezhurny.blend`).

```bash
B=/Applications/Blender.app/Contents/MacOS/Blender
# 1. Вырезать блок третьего этажа и отдельно персонажа (оригиналы не меняются)
$B -b -Y NIS_v102.blend          -P tools/menu-film/trim.py    -- /tmp/block.blend
$B -b -Y Object02_Dezhurny.blend -P tools/menu-film/monitor.py -- /tmp/figure.blend
# 2. Кадры пролёта, кадр со сбоем ламп, пять кадров гаснущего коридора, картинки режимов (около получаса на M-чипе, можно прерывать)
$B -b -Y /tmp/block.blend -P tools/menu-film/film.py -- /tmp/frames /tmp/figure.blend --range 0 400 --res 1600x900 --samples 32 --resume
$B -b -Y /tmp/block.blend -P tools/menu-film/film.py -- /tmp/frames /tmp/figure.blend --fault --t 0 --res 1600x900 --samples 32
$B -b -Y /tmp/block.blend -P tools/menu-film/film.py -- /tmp/frames /tmp/figure.blend --watch --res 1600x900 --samples 32
$B -b -Y /tmp/block.blend -P tools/menu-film/film.py -- /tmp/cards  /tmp/figure.blend --cards --res 960x680 --samples 32
# 3. Собрать в dist/landing и прописать новое имя плёнки в landing.js
python3 tools/menu-film/pack.py /tmp/frames /tmp/cards
```

Проверить один момент: `--t 5.3 --res 768x432 --samples 12`.
Если меняется камера в кабинете 305, обнови углы телевизора в `landing-flight.js`: их печатает `film.py … --tv`.
