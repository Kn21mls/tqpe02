# Проверка и критерии готовности

Команды для PowerShell из корня `tqpe02-godot`. Пути проверять перед запуском. Во время подготовки плана штатные девять наборов Q1 прошли в текущей рабочей копии. Также отдельно проверены графические кадры Windows. Остальные пункты — проверки будущих изменений.

## Q1 · Быстрый и полный прогоны

```powershell
git status -sb
$godot = (Resolve-Path 'build/godot-engine/windows/Godot_v4.8-stable_win64.exe').Path
python godot/tools/build.py --godot $godot test --suite boot_smoke.gd
git diff --check
```

Для конкретной задачи заменить boot_smoke.gd на существующий тест. Финальная проверка всех девяти встроенных наборов одной командой.

```powershell
python godot/tools/build.py --godot $godot test
```

Список `tools/build.py:29–31` — modes_hunt, free_interactions, modes_rooms, modes_patrol, boot_smoke, render_budget, touch_input, camera_response, spawn_readiness. Проверять exit code **каждой** команды и строки SCRIPT ERROR, SHADER ERROR, ERROR. Не считать пройденным тест, который не запускался. На свежей копии при отсутствии импортов сперва изучить `godot/ENGINE.md` и `godot/AGENTS.md`. Команда `python godot/tools/build.py --godot $godot import` готовит ресурсы. На рабочей копии без необходимости её не повторять.

**Предлагаемые добавления.** После создания `tests/ui_loading.gd` как SceneTree со своим quit(0/1) запускать `& $godot --headless --path godot --script res://tests/ui_loading.gd`. Новый файл не попадает в --suite автоматически. Аналогично выделить ui_navigation.gd и ui_layout.gd по необходимости. В навигации считать вызовы через сигнал и имитировать события, в layout ждать раскладку, проверять get_global_rect, видимость, минимумы и пересечения активных целей. Не фиксировать текст изменяющихся часов. Проверить новые файлы через `git status --short --untracked-files=all`, так как diff не показывает незарегистрированные файлы.

## Q2 · Графический проход

```powershell
$shots = Join-Path (Get-Location) ('.rcs/plans/nis-ui/local/after/' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $shots -Force | Out-Null
$env:NIS_SMOKE_CAPTURES = $shots
try {
    & $godot --path godot --resolution 1280x720 --script res://tests/boot_smoke.gd
} finally {
    Remove-Item Env:NIS_SMOKE_CAPTURES -ErrorAction SilentlyContinue
}
```

Запускать в тестовом окне. Графический smoke двигает персонажа и может захватить курсор. Он снимает только 01-menu, 02-free, 03-hunt при графическом рендерере (`tests/boot_smoke.gd:80–90,118–169`). Для остальных кадров — отдельный тестовый сценарий или ручная проверка через `python godot/tools/build.py --godot $godot run`. Для быстрого loading ловить первый `RenderingServer.frame_post_draw` после открытия страницы. Для стабильных фаз использовать тестовый сценарий с контролируемыми событиями без задержки в коде игры.

| Группа | Минимальный набор кадров и переходов |
|---|---|
| Меню | 5 ракурсов, самый длинный EN, клавиатурный фокус на сервисе, inspect, info и обе ветки Hunt |
| Карта | Старт, скачивание на 47 и 99%, подготовка, ожидание сети, ошибка через 6 с, повтор до игрового кадра. Полный набор L3 в LOADING.md |
| Сеть | Форма с ошибкой, ведущий один и с гостем, гость, долгая связь, передача ведущего, возврат после отказа |
| Настройки | 9 значений, язык, keyboard focus, временные настройки, reduced и VHS вместе, авторазрешение, возврат из паузы |
| Матч | Free, самолёт, укрытие, Hunt с разными ролями, 4 типа щитков, Chaos, шторка Seek, REC и просмотр Operators, итог с реваншем и без |
| Ввод | Мышь и клавиатура отдельно, touch и несколько пальцев, потеря фокуса, вход/выход fullscreen, переход touch после мыши |

В базовом прогоне 1280×720 RU проверить все страницы. Затем 1920×1080 EN, 1024×768 RU, 2560×1080, 1280×800, 844×390, 640×360, портрет 390×844 — для каждой группы минимум длинный текст, фокус, загрузка, HUD и возврат. На телефоне подтвердить масштаб и нажатия отдельно. Если платформа недоступна, обозначить размер проверенного окна и что остаётся неподтверждённым.

## Q3 · Экспорт и Web

При наличии совместимых шаблонов. Сверить `godot/ENGINE.md:37–62` и `godot/QA_WEB.md`. Сборка требует свежего каталога. В терминале A оставить локальный preview запущенным только на время проверки.

```powershell
$godot = (Resolve-Path 'build/godot-engine/windows/Godot_v4.8-stable_win64.exe').Path
$out = Join-Path (Get-Location) ('build/ui-web-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
python godot/tools/build.py --godot $godot export web --output $out
if ($LASTEXITCODE -eq 0) { node godot/tools/preview.mjs "$out/web" }
```

Терминал B, Chrome при наличии указанного пути, иначе подставить найденный Chromium. Сначала обычный запуск, затем отдельные профили для повторного входа, фиксированного разрешения и отказа.

```powershell
$env:CHROMIUM_EXECUTABLE = (Resolve-Path 'C:/Program Files/Google/Chrome/Application/chrome.exe').Path
$env:NIS_WEB_EXPECT_DEFERRED = 'rc07-(shared|solo)-.*\.pck$'
$url = 'http://127.0.0.1:4690/'
$qa = Join-Path (Get-Location) ('build/ui-qa-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
node godot/tools/smoke_web.mjs $url "$qa/default" --warm-reload
node godot/tools/smoke_web.mjs $url "$qa/fixed" --fixed-resolution
node godot/tools/smoke_web.mjs $url "$qa/recovery" --reject-solo-once
```

При необходимости `$env:NIS_WEB_SOFTWARE='1'` даёт только программный прогон. Отчёты такого прохода не подтверждают FPS на видеокарте. Завершить собственный preview после тестов.

**Скрытая зависимость.** В `tools/smoke_web.mjs:148–183,241–265` окно 1280×720. Исходные точки Settings (990,50), Auto− (358,565), Done (260,627), Play (260,505) в нескольких ветках, Resume (260,238), Main menu (260,352). При переносе пересчитать по фактическим прямоугольникам кнопок, сделать одну функцию клика по имени в тесте. Сохранить реальные жесты, проверки движения, data-nis-ready, data-nis-load-error, data-nis-auto, data-nis-scale и повтор после сбоя. Не подменять навигацию прямым вызовом игровых функций в браузерном тесте.

## Q4 · Две локальные сессии

В отдельном тестовом PowerShell по `godot/ENGINE.md:63–73`. При занятом порте сначала выяснить причину, чужие процессы не завершать. Только loopback.

```powershell
Remove-Item Env:NIS_DEV_ROOM_SOCKET_URL -ErrorAction SilentlyContinue
$env:NIS_PLAYTEST_RECOVERY_W4 = '1'
$env:NIS_PLAYTEST_SEEK_SEARCH = '1'
$env:NIS_PLAYTEST_STATIONS = '1'
node tools/lan-server.js --loopback --rc07 --zones
```

Во втором терминале по одной команде для нужного режима. Сценарии с --objective доступны только для трёх перечисленных режимов (`tests/room_boot_pair.mjs:10–27`).

```powershell
$env:GODOT = (Resolve-Path 'build/godot-engine/windows/Godot_v4.8-stable_win64.exe').Path
node godot/tests/room_boot_pair.mjs hunt
node godot/tests/room_boot_pair.mjs chaos --objective
node godot/tests/room_boot_pair.mjs seek --objective
node godot/tests/room_boot_pair.mjs operators --objective
```

Дополнительно открыть два графических клиента, вступить по коду, сменить фокус, опоздать к загрузке, проверить смену роли и итог у обоих. Скрытые сущности и действия ведущего гостю недоступны. Отдельно помечать проверку транспорта, headless-пары и визуальный матч. Завершить свой локальный сервер.

## Q5 · Бюджет и решение о готовности

Предлагаемые пороги, уточнить после контрольных замеров на одной машине. Снять по три сопоставимых прогона до и после. Один браузер и GPU, одинаковое качество и разрешение, отдельно холодный вход, отдельно повтор. Сравнить медианы. При большом разбросе повторить измерение и привести диапазон.

- Время до видимого меню и от Play до ready — рост не больше 10% или 150 мс, брать больший допуск. Никакой обязательной выдержки экрана загрузки. Первоначальный Web-пакет — цель до +1 МиБ на шрифты и оформление. Запросы карты до Play — ноль.
- Для игрового кадра ориентир изменения p95 времени кадра до +1 мс или 5%, брать больший допуск. Измерять одинаковый маршрут и минимум 300 кадров в отдельном профилировании. Короткий smoke для такого решения недостаточен. Сравнить Low и Medium с отключённым авторазрешением. Автоматический режим проверить отдельно.
- За 10 циклов меню → игра → пауза → выход не накапливаются экземпляры HUD, GameSession, tweens, аудио и подключения. Проверить не только память процесса, но и число живых узлов после очистки.
- Если показатели хуже, отключать по одному необязательный шум, фоновую анимацию, усложнённый свет. Сохранять читабельность, маршруты и правила. При регрессии изолировать собственную правку в затронутом компоненте. Не применять массовый откат.
- Блокируют готовность невозможность запуска/выхода, неверная фаза, выдача скрытой информации, непреднамеренное сетевое действие, пропажа ввода или текста. Отдельно указать непроверенные среды и визуальную полировку. Решение о выпуске за пределами плана.
