extends Control
signal action(id: String)
const Preferences := preload("res://scripts/ui/preferences.gd")
const NisTheme := preload("res://scripts/ui/nis_theme.gd")
const MenuScaffold := preload("res://scripts/ui/menu_scaffold.gd")
const MODES := ["free","hunt","chaos","seek","operators"]
const RU := ["СВОБОДНАЯ ИГРА","ОХОТА ДЕЖУРНОГО","ШКОЛЬНЫЙ ХАОС","ПРЯТКИ","ОПЕРАТОРЫ"]
const EN := ["FREE PLAY","HALL MONITOR HUNT","SCHOOL CHAOS","HIDE AND SEEK","OPERATORS"]
const INK := Color("101616")
const PAPER := Color("f2ebda")
const AMBER := Color("eeb76c")
const SHADE := preload("res://shaders/shade.gdshader")
const LOGO := preload("res://assets/generated/nis.svg")
var prefs: Preferences
var selected := 0
var page := ""
var _rows: Array[Button] = []
var _clock: Label
var _status: Label
var _go: Button
var _modes_title: Label
var _message: Label
var _loading_title: Label
var _screen := ""
var name_field: LineEdit
var invite: LineEdit
var address: LineEdit
var prompt := ""
var room_host := ""
var _nick := ""
var _invite := ""
var _font: FontVariation
var _mono: FontVariation
var _theme: Theme
var _clock_next := 0
var _page_serial := 0
var _focus_serial := 0
var _focus_target := &""
var _animations: Array[Tween] = []

func _ready() -> void:
	_font = FontVariation.new()
	_font.base_font = ThemeDB.fallback_font
	_font.variation_embolden = 0.65
	_mono = FontVariation.new()
	_mono.base_font = ThemeDB.fallback_font
	_mono.spacing_glyph = 1
	_theme = NisTheme.build()
	mouse_filter = Control.MOUSE_FILTER_IGNORE

func tr2(ru: String, en: String) -> String:
	return en if prefs.lang=="en" else ru

func title() -> String:
	return (EN if prefs.lang=="en" else RU)[selected]

func _reset(next: String, shade := true) -> void:
	_cancel_animations()
	_focus_target = _focused_control_id()
	_page_serial += 1
	if is_instance_valid(name_field):
		_nick = name_field.text
		_invite = invite.text
		room_host = address.text
	name_field = null
	_rows.clear()
	page = next
	for child in get_children():
		remove_child(child)
		child.queue_free()
	_clock = null
	_status = null
	_go = null
	_message = null
	_loading_title = null
	visible = true
	_schedule_focus_restore()
	if not shade: return
	var overlay := ColorRect.new()
	add_child(overlay)
	overlay.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	overlay.mouse_filter = Control.MOUSE_FILTER_IGNORE
	if next == "loading":
		overlay.color = Color("152020")
		return
	var mat := ShaderMaterial.new()
	mat.shader = SHADE
	mat.set_shader_parameter("depth",1.0 if next=="main" else 1.45)
	overlay.material = mat

func _focused_control_id() -> StringName:
	if not is_inside_tree() or get_viewport() == null:
		return &""
	var focus_owner := get_viewport().gui_get_focus_owner()
	if focus_owner == null or focus_owner == self or not is_ancestor_of(focus_owner):
		return &""
	var id := focus_owner.name
	if id == &"" or String(id).begins_with("@"):
		return &""
	return id

func _focus_after_layout(id: StringName = &"") -> void:
	if id != &"":
		_focus_target = id
	_schedule_focus_restore()

func _schedule_focus_restore() -> void:
	if _focus_target == &"" or not is_inside_tree():
		return
	_focus_serial += 1
	_apply_focus_after_layout(_focus_serial, _page_serial)

func _apply_focus_after_layout(request: int, page: int) -> void:
	await get_tree().process_frame
	if not is_inside_tree() or request != _focus_serial or page != _page_serial:
		return
	if _focus_target == &"":
		return
	var target := find_child(String(_focus_target), true, false) as Control
	if target == null or not is_instance_valid(target) or target.is_queued_for_deletion():
		return
	if not target.is_inside_tree() or not target.is_visible_in_tree():
		return
	if target.focus_mode == Control.FOCUS_NONE:
		return
	var current := get_viewport().gui_get_focus_owner()
	if current != null and is_instance_valid(current) and is_ancestor_of(current) and current != target:
		return
	target.grab_focus()

func _track_animation(tween: Tween) -> Tween:
	_animations.append(tween)
	tween.finished.connect(_animation_finished.bind(tween), CONNECT_ONE_SHOT)
	return tween

func _animation_finished(tween: Tween) -> void:
	_animations.erase(tween)

func _cancel_animations() -> void:
	for tween in _animations:
		if tween != null and tween.is_valid():
			tween.kill()
	_animations.clear()

func _put(item: Control, x: float, y: float, w: float, h: float, corner := PRESET_TOP_LEFT) -> void:
	add_child(item)
	item.set_anchors_preset(corner)
	item.offset_left = x
	item.offset_top = y
	item.offset_right = x+w
	item.offset_bottom = y+h

func _box(color: Color, edge := Color.TRANSPARENT) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = color
	style.border_width_left = 3
	style.border_color = edge
	style.content_margin_left = 14
	style.content_margin_right = 14
	return style

func _label(value: String, x: float, y: float, w: float, h: float, size_px := 17, color := PAPER, corner := PRESET_TOP_LEFT) -> Label:
	var item := Label.new()
	item.mouse_filter = Control.MOUSE_FILTER_IGNORE
	item.text = value
	item.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	item.add_theme_font_override("font", _font if size_px>=18 else _mono)
	item.add_theme_font_size_override("font_size",size_px)
	item.add_theme_color_override("font_color",color)
	item.add_theme_color_override("font_shadow_color",Color(0,0,0,0.7))
	item.add_theme_constant_override("shadow_offset_y",2)
	_put(item,x,y,w,h,corner)
	return item

func _button(value: String, id: String, x: float, y: float, w := 364.0, h := 46.0, primary := false, corner := PRESET_TOP_LEFT, fs := 18) -> Button:
	var item := Button.new()
	item.name = id
	item.text = value
	item.alignment = HORIZONTAL_ALIGNMENT_LEFT
	item.add_theme_font_override("font",_font)
	item.add_theme_font_size_override("font_size",fs)
	item.add_theme_stylebox_override("normal",_box(Color("f3dfaf") if primary else Color("101514b8")))
	item.add_theme_stylebox_override("hover",_box(Color("fff4ce") if primary else Color("252a27de"),AMBER))
	item.add_theme_stylebox_override("pressed",_box(AMBER))
	item.add_theme_stylebox_override("focus",_box(Color.TRANSPARENT,AMBER))
	item.add_theme_color_override("font_color",INK if primary else PAPER)
	item.add_theme_color_override("font_focus_color",INK if primary else PAPER)
	item.add_theme_color_override("font_hover_color",INK if primary else Color.WHITE)
	item.add_theme_color_override("font_pressed_color",INK)
	item.add_theme_color_override("font_disabled_color",Color("c1bbaa"))
	item.pressed.connect(_pressed.bind(id))
	_put(item,x,y,w,h,corner)
	return item

func _pressed(id: String) -> void:
	if id.begins_with("select_"):
		choose(int(id.right(1)))
		return
	action.emit(id)

func choose(i: int) -> void:
	selected = posmod(i,MODES.size())
	_clock_next = 0
	for j in _rows.size():
		var active := j==selected
		_rows[j].add_theme_stylebox_override("normal",_box(Color("252821cf") if active else Color.TRANSPARENT,AMBER if active else Color.TRANSPARENT))
		_rows[j].add_theme_color_override("font_color",PAPER if active else Color("d4d4cd"))
	action.emit("view")

func main() -> void:
	_reset("main")
	var mark := TextureRect.new()
	mark.texture = LOGO
	mark.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	mark.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	_put(mark,83,139,346,73)
	for i in MODES.size():
		var text: String = (EN if prefs.lang=="en" else RU)[i]
		var row := _button("       "+text,"select_%d"%i,83,235+i*46,364,41,false,PRESET_TOP_LEFT,18)
		row.add_theme_color_override("font_shadow_color",Color.BLACK)
		_rows.append(row)
		_label("%02d"%(i+1),96,235+i*46,30,41,13,AMBER)
	_go = _button(tr2("▶   ИГРАТЬ                       ENTER","▶   PLAY                            ENTER"),"play",83,483,364,48,true)
	_button(tr2("+   О РЕЖИМЕ","+   HOW TO PLAY"),"info",83,541,170,36,false,PRESET_TOP_LEFT,14)
	_button(tr2("ОСМОТРЕТЬСЯ","LOOK AROUND"),"look",264,541,183,36,false,PRESET_TOP_LEFT,14)
	_button(tr2("КОМНАТЫ","ROOMS"),"rooms",-494,29,130,42,false,PRESET_TOP_RIGHT,14)
	_button(tr2("НАСТРОЙКИ","SETTINGS"),"options",-360,29,146,42,false,PRESET_TOP_RIGHT,14)
	_button(tr2("EN","RU"),"language",-210,29,56,42,false,PRESET_TOP_RIGHT,14)
	_button("[ ]","full",-150,29,67,42,false,PRESET_TOP_RIGHT,23)
	_clock = _label("",-410,-70,326,30,14,PAPER,PRESET_BOTTOM_RIGHT)
	_clock.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	choose(selected)

func _process(_dt: float) -> void:
	var now := Time.get_ticks_msec()
	if is_instance_valid(_clock) and now>=_clock_next:
		_clock_next = now+1000
		var place: String = (["АТРИУМ","КОРИДОР ФИЗИКИ","СПОРТЗАЛ","ЛЕСТНИЦА","АКТОВЫЙ ЗАЛ"] if prefs.lang=="ru" else ["ATRIUM","PHYSICS HALL","GYM","STAIRS","AUDITORIUM"])[selected]
		_clock.text = place + "    |    " + Time.get_time_string_from_system()

func _theme_label(value: String, x: float, y: float, w: float, h: float, variation: StringName) -> Label:
	var item := Label.new()
	item.mouse_filter = Control.MOUSE_FILTER_IGNORE
	item.text = value
	item.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	item.theme = _theme
	item.theme_type_variation = variation
	_put(item,x,y,w,h)
	return item

func _text_action(value: String, id: String, x: float, y: float, h := 46.0, corner := PRESET_TOP_LEFT) -> Button:
	var item := Button.new()
	item.name = id
	item.text = value
	item.alignment = HORIZONTAL_ALIGNMENT_LEFT
	item.theme = _theme
	item.theme_type_variation = &"TextAction"
	item.pressed.connect(_pressed.bind(id))
	_put(item,x,y,NisTheme.action_width(value),h,corner)
	return item

func _heading(text: String, y := 105.0, themed := false) -> Label:
	_label("NIS FILES     /     "+title(),83,y-36,620,26,14,AMBER)
	if themed:
		return _theme_label(text,83,y,780,56,&"Heading")
	return _label(text,83,y,780,56,34)

func info() -> void:
	_reset("info")
	_heading(tr2("Как играть","How to play"),105.0,true)
	var ru := ["Исследуйте школу без таймера. Нажмите P, чтобы достать бумажный самолётик. ЛКМ — бросок.","Выполните задания на трёх щитках. Дежурный слышит бег и открывающиеся двери. Уходите из поля зрения и прячьтесь.","Доставьте предмет в зону своей команды, затем соревнуйтесь в точности бросков. Игра для двух и более участников.","Спрячьтесь до конца отсчёта или найдите других игроков. Пользуйтесь укрытиями и отвлекающими звуками.","Снимите необычное событие вместе с друзьями. Удерживайте цель в видоискателе и посмотрите запись в кабинете 305."]
	var en := ["Explore without a timer. Press P to take out a paper plane, then click to throw.","Solve three panel puzzles. The monitor hears running and doors. Break line of sight and find cover.","Deliver an object to your team’s zone, then compete for accurate throws. Two or more players.","Hide before the countdown ends or find other players. Use cover and distractions.","Film unusual events with friends. Keep the subject framed and replay your footage in room 305."]
	var text: String = (en if prefs.lang=="en" else ru)[selected]
	var para := _label(text,83,187,485,146,20)
	para.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_label(tr2("WASD   Ходьба      Shift   Бег      C   Присед\nПробел   Прыжок      E   Действие\nЛКМ   Бросок      Esc   Пауза","WASD   Walk      Shift   Run      C   Crouch\nSpace   Jump      E   Interact\nLeft click   Throw      Esc   Pause"),83,345,520,110,16)
	_button(tr2("ИГРАТЬ","PLAY"),"play",83,487,364,48,true)
	_text_action(tr2("НАЗАД","BACK"),"back",83,546)

func pick_hunt() -> void:
	_reset("hunt", false)
	var frame := MenuScaffold.new(_theme, 1.45)
	add_child(frame)
	frame.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	frame.set_context(tr2("NIS FILES     /     ОХОТА", "NIS FILES     /     HUNT"))
	frame.set_heading(tr2("Охота Дежурного", "Hall Monitor Hunt"))
	frame.set_body(tr2(
		"Выполните задания на трёх щитках. Дежурный слышит бег и открывающиеся двери. Уходите из поля зрения и прячьтесь.",
		"Solve three panel puzzles. The monitor hears running and doors. Break line of sight and find cover."
	))
	frame.set_status(tr2(
		"Tab — выбрать · Enter — подтвердить · Esc — назад",
		"Tab — select · Enter — confirm · Esc — back"
	))
	var solo := frame.add_action(tr2("ИГРАТЬ ОДНОМУ", "PLAY SOLO"), &"solo")
	solo.pressed.connect(_pressed.bind("solo"))
	var connect := frame.add_action(tr2("ИГРАТЬ С ДРУЗЬЯМИ", "PLAY WITH FRIENDS"), &"connect")
	connect.pressed.connect(_pressed.bind("connect"))
	var back := frame.add_action(tr2("НАЗАД", "BACK"), &"back")
	back.pressed.connect(_pressed.bind("back"))
	_status = frame.status
	_focus_after_layout(&"solo")

func _edit(placeholder: String, value: String, y: float, length: int) -> LineEdit:
	var line := LineEdit.new()
	line.placeholder_text = placeholder
	line.text = value
	line.max_length = length
	line.add_theme_stylebox_override("normal",_box(Color("101614eb"),Color("948774")))
	line.add_theme_stylebox_override("focus",_box(Color("141817"),AMBER))
	_put(line,83,y,430,46)
	return line

func lobby(origin: String, reason := "") -> void:
	_reset("lobby")
	_heading(tr2("Комната","Room"))
	name_field = _edit(tr2("Имя игрока","Player name"),_nick,191,20)
	address = _edit("http://127.0.0.1:4682",room_host if room_host!="" else origin,246,140)
	address.editable = not OS.has_feature("web")
	_button(tr2("СОЗДАТЬ КОМНАТУ","CREATE ROOM"),"host",83,310,430,48,true)
	invite = _edit(tr2("Код комнаты","Room code"),_invite,386,10)
	_button(tr2("ВОЙТИ ПО КОДУ","JOIN BY CODE"),"join",83,443,430)
	_button(tr2("НАЗАД","BACK"),"back",83,500)
	_status = _label(reason,83,554,520,96,16,AMBER)
	_status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART

func waiting(code: String) -> void:
	_reset("wait")
	_heading(tr2("Код комнаты","Room"))
	_label(code,83,168,505,72,48,AMBER)
	_button(tr2("КОПИРОВАТЬ КОД","COPY CODE"),"copy",83,248)
	_message = _label("",83,310,475,75,18)
	_message.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_go = _button(tr2("НАЧАТЬ МАТЧ","START ROUND"),"start",83,411,364,48,true)
	_button(tr2("ВЫЙТИ","LEAVE"),"back",83,474)
	_status = _label("",83,533,550,68,16,AMBER)

func roster(packet: Dictionary, my_id: String) -> void:
	var labels := PackedStringArray()
	for entry in packet.players:
		labels.append(entry.name if entry.name!="" else tr2("Гость","Guest"))
	_message.text = "  /  ".join(labels)
	_go.disabled = packet.owner!=my_id or packet.players.size()<2
	_go.visible = packet.owner==my_id
	_status.text = tr2("Нужен ещё один игрок","Waiting for a second player") if packet.players.size()<2 else ("" if packet.owner==my_id else tr2("Ждём старта от ведущего","Waiting for the host"))

func status(text: String) -> void:
	if is_instance_valid(_status): _status.text = text

func pause_menu() -> void:
	_reset("pause")
	_heading(tr2("Пауза","Pause"))
	_button(tr2("ПРОДОЛЖИТЬ","RESUME"),"resume",83,216,364,48,true)
	_button(tr2("НАСТРОЙКИ","SETTINGS"),"options",83,274)
	_button(tr2("В ГЛАВНОЕ МЕНЮ","MAIN MENU"),"back",83,332)

func result(text: String, can_retry: bool) -> void:
	_reset("result")
	_heading(tr2("Итог матча","Results"))
	var para := _label(text,83,172,550,160,23)
	para.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	if can_retry: _button(tr2("РЕВАНШ","REMATCH"),"retry",83,390,364,48,true)
	else: _label(tr2("Реванш запускает ведущий","The host can start a rematch"),83,390,520,46)
	_button(tr2("В ГЛАВНОЕ МЕНЮ","MAIN MENU"),"back",83,454)

func inspect() -> void:
	_reset("inspect",false)
	var back := _button(tr2("НАЗАД  ESC","BACK  ESC"),"look",83,578,185,44)
	back.grab_focus()
	_label(tr2("Мышь, стрелки или свайп","Mouse, arrows or swipe"),83,529,475,42,16)

func options() -> void:
	_reset("options")
	_heading(tr2("Настройки","Settings"),78)
	var keys := ["volume","fov","sensitivity","quality","intensity","reduced","vhs","fps","auto_scale"]
	var names := ["Звук","Угол обзора","Чувствительность","Графика","Атмосфера","Меньше движения","VHS","Показывать FPS","Авторазрешение"] if prefs.lang=="ru" else ["Volume","Field of view","Sensitivity","Graphics","Atmosphere","Reduced motion","VHS","Show FPS","Auto resolution"]
	for i in keys.size():
		var key: String = keys[i]
		var y := 143+50*i
		_label(names[i],83,y,294,45,18)
		var value: Variant = prefs.get(key)
		var text := str(value)
		match key:
			"quality": text = ["LOW","MEDIUM","HIGH"][value]
			"intensity": text = (["Выкл.","Мягкая","Обычная"] if prefs.lang=="ru" else ["Off","Soft","Standard"])[value]
			"reduced","vhs","fps","auto_scale": text = tr2("Вкл.","On") if value else tr2("Выкл.","Off")
		_button("−","less_"+key,335,y,46,44)
		var v := _label(text,384,y,130,44,17,AMBER)
		v.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		_button("+","more_"+key,517,y,46,44)
	_button(tr2("ГОТОВО","DONE"),"done",83,605,364,48,true)
	if not prefs.durable: _label(tr2("Только для этой сессии","Session only"),83,657,510,36,14,AMBER)

func loading(message: String) -> void:
	_reset("loading")
	_loading_title = _heading(message,300)
	_button(tr2("НАЗАД","BACK"),"back",83,391)

func loading_status(message: String) -> void:
	if is_instance_valid(_loading_title):
		_loading_title.text = message

func clear() -> void:
	_reset("game",false)
	visible = false
