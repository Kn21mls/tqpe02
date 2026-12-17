# Журнал редизайна

Это план. На момент подготовки изменения интерфейса не начинались. Исследование исходной версии — [AUDIT.md](AUDIT.md). Отмечать пункт только после проверок. Частичный результат оставить без галочки, в записи назвать препятствие и точку продолжения.

- [x] 00 · Контрольная сборка и журнал
- [x] 01 · Тема и шрифты
- [x] 02 · Переиспользуемый каркас и фокус
- [ ] 03 · Загрузка карты · новый экран
- [ ] 04 · Загрузка карты · честный прогресс
- [ ] 05 · Загрузка карты · отмена и повтор
- [ ] 06 · Главное меню и ввод
- [ ] 07 · Свет и движение пяти ракурсов
- [ ] 08 · Правила, Hunt и осмотр
- [ ] 09 · Настройки без потери фокуса
- [ ] 10 · Комнаты · форма и ошибки
- [ ] 11 · Ожидание, состав и связь
- [ ] 12 · Пауза и результаты
- [ ] 13 · Игровые слои и сообщения
- [ ] 14 · Свободная игра и укрытия
- [ ] 15 · Охота · роли и цели
- [ ] 16 · Щитки и головоломки
- [ ] 17 · Школьный хаос
- [ ] 18 · Прятки
- [ ] 19 · Операторы · съёмка и передача
- [ ] 20 · Операторы · просмотр в 305
- [ ] 21 · Сенсорное управление и адаптация
- [ ] 22 · Финальная проверка и стоимость эффектов

## Записи

Шаблон для каждой сессии

```text
Дата / ID / готово, частично или заблокировано
Изменённые пути и краткий итог
Запущенные команды, код завершения и результат
Кадры, размеры, язык, устройство
Ограничения и оставшаяся проверка
Следующий конкретный шаг
```

### 2026-12-17 · 00 · выполнено

```text
2026-12-17 / 00 / выполнено
Изменённые пути: только .rcs/plans/nis-ui/STATUS.md (пункт 00 и эта запись). Исходники клиента не менялись; local/after/00/ не создавался, визуальных правок нет.
Контекст: ветка migration/godot4, HEAD 6c5140f181f08ef5df3de101ddb6619ef5e9612c, git status -sb: M godot/project.godot (чужая правка, 13+/4−), неотслеживаемые .rcs/, godot/LICENSE, godot/addons/, godot/demo/, godot/post_process/, godot/shaders/scanlines.gdshader(.uid), godot/shaders/vhs.gdshader(.uid). git diff --check — exit 0, новых правок игры нет.
Редактор: build/godot-engine/windows/Godot_v4.8-stable_win64.exe — 4.8.stable.official.6b1d9928d, совпадает с ENGINE.md.
Команды и результаты:
- python3 godot/tools/build.py --godot "$(pwd)/build/godot-engine/windows/Godot_v4.8-stable_win64.exe" test --suite boot_smoke.gd → exit 1, Windows Godot отклонил WSL-путь проекта: Invalid project path specified: "/mnt/c/.../godot", aborting (воспроизводимое препятствие среды, не ошибка игры).
- Из godot/: ../build/godot-engine/windows/Godot_v4.8-stable_win64_console.exe --path . --headless --script res://tests/boot_smoke.gd → exit 0, BOOT_SMOKE success=true, failures=0, 29 проверок пройдено, renderer=headless, synthetic_input=true, load_ms free_menu_to_grounded=1386, hunt_confirm_to_grounded=1390.
- git diff --check → exit 0.
ID кнопок из boot_smoke: play, options, done, select_0…select_4, more_/less_ (volume, fov, sensitivity, quality, intensity, reduced, vhs, fps), solo, resume, back, host, join.
Координаты Web-smoke (1280×720, smoke_web.mjs:152–252): Settings (990,50), Auto− (358,565), Done (260,627), Play (260,505), Resume (260,238), Main menu (260,352).
Кадры: локальные кадры аудита local/*.png — 1280×720, reference.png 1920×1080, время 17:44–17:50; содержимое соответствует AUDIT.md. Исходники меню не менялись с HEAD 6c5140f и аудита, отличий меню не обнаружено; новых кадров нет, поэтому графическая/визуальная проверка и RU/EN на устройстве не выполнялись.
Ограничения среды: WSL2 Linux; node и chromium не в PATH Linux (есть Windows Node 22.24.0 в build/godot-engine/node/ и Chrome в /mnt/c/Program Files/...); DISPLAY=:0; build/godot/web отсутствует; Web/Q2+ и сеть не запускались; headless-проход не заменяет визуальную проверку.
Следующий шаг: карточка 01 (тема и шрифты) — прочитать задачу и сверить diff перед началом.
```

### 2026-12-17 · 01 · выполнено

```text
2026-12-17 / 01 / выполнено
Изменённые пути:
- godot/scripts/ui/nis_theme.gd (+ .uid): typed-фабрика Theme; 3 757 + 20 байт. Один общий экземпляр (static _shared), цвета/размеры/состояния, вариации Heading и TextAction. Шрифтовые экземпляры создаются один раз при сборке темы в _ready, не в _process.
- godot/scripts/ui/main_menu.gd: подключена тема; пилот только на заголовке info() (Heading, 40 px) и вторичной кнопке back (TextAction, 18 px, ширина по тексту). Для них не вызываются старые _label/_button с локальными overrides; остальные элементы не трогались.
- godot/assets/ui/fonts/: PixelifySans[wght].ttf 79 160 байт + PixelifySans-OFL.txt 4 488; GolosText[wght].ttf 180 364 + GolosText-OFL.txt 4 394. Итого 4 файла, 268 406 байт (только шрифты 259 524). Оба OFL 1.1, закреплены коммиты google/fonts 0bedc6c6c759146230b4ccf176ae6e2054dd5ea2 и 2441095a0a400b0e55902565efb75344ffe8cfca; sha256 ttf 9ba86cd010a4de309d263ceff8e8044092c9db7efda869620cb9ff1c4389e8a5 и 7beaf350d662e9304e61f0781d90ff340ed013c04b2e56607a160db444be2a4c. Godot создал .ttf.import 795 и 785 байт.
Фактические шрифты: Heading — Pixelify Sans (wght 700, 40 px), fallback Golos Text → ThemeDB.fallback_font; TextAction/умолчание — Golos Text (wght 500, 18 px), fallback ThemeDB.fallback_font. Реальный fallback в рендере — Open Sans SemiBold. Кегли в теме: heading 40, selected 37, mode 31, subtitle 23, text 19, action 18, caption 17, number 26. TextAction: normal/disabled без заливки, hover FIELD, pressed/hover_pressed тонированы, focus — нижняя линия 2 px #E7E5DD с offset 2 px.
Команды и результаты (из godot/):
- ../build/godot-engine/windows/Godot_v4.8-stable_win64_console.exe --path . --headless --import → exit 0, импортированы только два новых шрифта; сообщения о чужих demo/post_process не относятся к задаче и не правились.
- ../build/godot-engine/windows/Godot_v4.8-stable_win64_console.exe --path . --headless --script res://tests/boot_smoke.gd → exit 0, BOOT_SMOKE success=true, failures=0, 29 проверок, load_ms free=1389, hunt=1386, renderer=headless.
- Временный capture-скрипт (после прогона удалён, в репозитории не остался): Windows Godot, OpenGL 3.3 Compatibility, Intel UHD, 1280×720 → exit 0, 24 проверки. Heading тема == TextAction тема == NisTheme.build(); focus border bottom=2, draw_center=false; has_focus=true для RU и EN; heading 40 > action 18; шрифты подставлены. Покрытие строки «Ёж, Щитки № 03 · Δ × 0:09 ↗ 24 м — 99%» и длинного имени: missing=[] для обеих цепочек; Δ уходит в Open Sans SemiBold (fallback), ↗ у Pixelify Sans — в Golos Text; остальные символы в базовых шрифтах. Визуально в glyphs.png пропусков нет.
- Проверка контраста по пикселям кадров: подложка под заголовком удержана ≤ #252B2B; заголовок ≥7,79:1, текст действия ≥10:1 (в фокусе светлее), линия фокуса ≥15:1 — выше порогов 3:1/4,5:1.
- Проверка экспорта: ../build/godot-engine/windows/Godot_v4.8-stable_win64_console.exe --path . --headless --export-pack "Web" C:/Users/Nout/AppData/Local/Temp/nis-ui-01/export-check.pck → exit 0; в PCK присутствуют .godot/imported/GolosText[wght].ttf-*.fontdata и PixelifySans[wght].ttf-*.fontdata, а также .ttf.import. OFL .txt в PCK не попадают: export_filter=all_resources пакует ресурсы, а не txt; лицензии лежат рядом со шрифтами в исходниках — учесть при финальной упаковке лицензий.
- git diff --check → exit 0. Итоговый git status: только M godot/scripts/ui/main_menu.gd (плюс чужие M godot/project.godot и untracked), новые godot/scripts/ui/nis_theme.gd(+.uid) и godot/assets/ui/fonts/; project.godot, generated-знак, addons/demo/post_process/shaders не трогались.
Кадры (1280×720, Windows OpenGL Compatibility): .rcs/plans/nis-ui/local/after/01/ru-info-focus.png, en-info-focus.png — экран info, заголовок и кнопка «НАЗАД»/BACK с видимым фокусом; glyphs.png — тестовая строка и длинное имя. Кадры лежат в игнорируемой local/after/01/.
Ограничения: карточка намеренно охватывает только один заголовок и одну вторичную кнопку; остальные экраны/кнопки сохраняют старые локальные overrides до задач 02+. Реальный Web-экспорт/Q3 и браузерный рендер не запускались (build/godot/web отсутствует); проверялся только состав export-pack. Контраст измерен по сохранённым кадрам, не по всем будущим состояниям.
Следующий шаг: карточка 02 «Переиспользуемый каркас и фокус» — прочитать tasks/02.md, расширить общий Theme/вариации и контейнерный каркас, переиспользуя nis_theme.gd; не начинать 03.
```

### 2026-12-17 · 02 · выполнено

```text
2026-12-17 / 02 / выполнено
Изменённые пути:
- godot/scripts/ui/menu_scaffold.gd (+ .uid, 5 351 + 20 байт): переиспользуемый каркас Control. Backdrop с res://shaders/shade.gdshader (depth 1,45); SafeField — градиент #080D0E шириной 900 px (alpha 0,95→0,90 на 0,62→0,84 на 0,85→0 на 1,0); SafeMargin 112/112/64/36; колонка 580 px; HeaderStack (Context — Caption 17, Heading — Heading 40), Body — Golos Text 19, Actions (VBox, шаг 10), нижний Status — Hint 16. Методы set_context/set_heading/set_body/set_status/add_action. Button создаётся с id=name, variation TextAction, шириной NisTheme.action_width(text), высотой 44, FOCUS_ALL; весь полноэкранный декор, контейнеры и подписи — MOUSE_FILTER_IGNORE.
- godot/scripts/ui/nis_theme.gd (+ .uid от 01): база Label — Golos Text 19, color TEXT, без тени; добавлены Caption (17, MUTED) и Hint (16, MUTED); action_width(value, variation := &"TextAction"). Heading и TextAction не менялись.
- godot/scripts/ui/main_menu.gd: подключён MenuScaffold; pick_hunt() использует _reset("hunt", false) и каркас вместо старого overlay/абсолютных _button. Context «NIS FILES / ОХОТА|HUNT», heading, RU/EN body, подсказка Tab/Enter/Esc, кнопки solo/connect/back сохраняют id, порядок, pressed→_pressed и публичный API. Добавлены: _reset первым вызывает _cancel_animations(), запоминает ID фокуса и увеличивает page serial; _focus_after_layout(id) и _apply_focus_after_layout ждут process_frame, сверяют page/focus serial, затем проверяют is_instance_valid/queued/is_inside_tree/is_visible_in_tree/focus_mode и не перебивают уже полученный фокус; _track_animation/_animation_finished/_cancel_animations — реестр твинов и kill до очистки детей. pick_hunt ставит отложенный фокус на solo. Новых твинов в карточке нет: отмена — инфраструктура для следующих страниц. Остальные страницы, публичные методы/сигналы и Boot не менялись.
Команды и результаты (из godot/):
- Временный диагностический SceneTree-скрипт (после прогонов удалён, в репозитории не остался): ../build/godot-engine/windows/Godot_v4.8-stable_win64_console.exe --path . --headless --script res://tests/_tmp_ui_frame_02.gd → exit 0, 101 проверка, failures=0, renderer=headless.
- Тот же скрипт графически: DISPLAY=:0 WSLENV=NIS_UI_CAPTURE NIS_UI_CAPTURE='C:\Users\Nout\AppData\Local\Temp\nis-ui-02' ../build/...console.exe --path . --script res://tests/_tmp_ui_frame_02.gd → exit 0, 104 проверки (101 + 3 capture), failures=0, renderer=Windows, OpenGL API 3.3.0 Compatibility, Intel UHD, 1280×720.
- Проверки скрипта: 3 Button Hunt с именами на самих кнопках; solo/connect/back нажимаются (solo — Q1, connect → lobby, back → main); фокус после входа на solo (живой видимый), Tab solo→connect→back→solo, Shift+Tab обратно; заголовок y=96, колонка x=112 шириной 580, стеки без пересечений, status на нижнем поле 36 px; Backdrop/SafeField/SafeMargin/Column/HeaderStack/Actions/подписи IGNORE; 10 циклов Hunt→Назад→Hunt реальными кликами и 10 быстрых pick_hunt/main подряд без кадра — без ошибок, после возврата узлы Hunt удалены, focus owner null/valid; EN-тексты и действия внутри колонки, фокус solo.
- ../build/godot-engine/windows/Godot_v4.8-stable_win64_console.exe --path . --headless --import → exit 0, создан scripts/ui/menu_scaffold.gd.uid; в логе остались чужие SCRIPT ERROR/ERROR по untracked demo/post_process (res://vhs_shader_pack_lite/...shaders отсутствуют) — не относятся к задаче, исходники не правились.
- Полный headless-набор прямыми вызовами Godot 4.8.stable (6b1d9928d): все 9 наборов exit 0 — modes_hunt «0 failures», free_interactions PASS, modes_rooms «0 failures», modes_patrol (--fixed-fps 60) exit 0, boot_smoke success=true/failures=0/29 проверок, load_ms free=1412, hunt=1370, render_budget PASS, touch_input 22 проверки/0 failures, camera_response PASS, spawn_readiness PASS; SCRIPT ERROR/SHADER ERROR/ERROR в логах нет.
- git diff --check → exit 0. Итог: M godot/scripts/ui/main_menu.gd (плюс чужие M project.godot и untracked), новые scripts/ui/menu_scaffold.gd(+.uid), scripts/ui/nis_theme.gd(+.uid) и assets/ui/fonts/; project.godot, Boot, addons/demo/post_process/shaders не менялись.
Кадры (1280×720, Windows OpenGL Compatibility, .rcs/plans/nis-ui/local/after/02/): ru-hunt-focus-solo.png (фокус на solo), ru-hunt-focus-connect.png (Tab → connect), en-hunt-focus-solo.png (EN, фокус solo). По контрольным точкам кадров фон под текстом в колонке ≤ #1E2423, контраст #E7E5DD ≥ 10:1; видны тёмное левое поле, шапка, три текстовых действия без плашек и нижняя подсказка.
Ограничения: мигрирована только Hunt; main, info, lobby, wait, pause, result, options, inspect, loading сохраняют старые локальные overrides/абсолютные координаты до задач 06+. Отмена анимаций — только инфраструктура (активных твинов в карточке не создавалось). Проверен 1280×720; адаптация 640×360/портрет/1920×1080, touch, Web/Q2+ не запускались. build.py с Windows Godot по-прежнему не принимает WSL-путь проекта.
Следующий шаг: задача 03 не начата и автоматически не запускается; ждать отдельной команды.
```
