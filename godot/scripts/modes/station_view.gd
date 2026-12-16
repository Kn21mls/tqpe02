extends PanelContainer

signal key_pressed(key: int)
signal cancel
signal replay
const Rules := preload("res://scripts/modes/station_rules.gd")
const HudSkin := preload("res://scripts/ui/hud_style.gd")
const SYMBOLS := ["O", "Δ", "X"]
var english := false
var body := VBoxContainer.new()
var title := Label.new()
var instruction := Label.new()
var code := Label.new()
var status := Label.new()
var keys: Array[Button] = []
var repeat := Button.new()
var leave := Button.new()
var _lamp_readout := Label.new()
var _lamps: Array[ColorRect] = []
var _lamp_state := -1

func setup(en: bool) -> void:
	english = en
	visible = false
	custom_minimum_size = Vector2(514, 0)
	set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	grow_horizontal = Control.GROW_DIRECTION_BOTH
	grow_vertical = Control.GROW_DIRECTION_BOTH
	add_theme_stylebox_override("panel",HudSkin.slate(19.0))
	add_child(body)
	body.add_theme_constant_override("separation",11)
	body.add_child(title)
	body.add_child(instruction)
	HudSkin.label(title,25,HudSkin.PAPER)
	HudSkin.label(instruction,20,HudSkin.TEXT)
	HudSkin.label(code,43,HudSkin.PAPER,true)
	HudSkin.label(status,18,HudSkin.MUTED)
	instruction.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	instruction.custom_minimum_size = Vector2(448,58)
	instruction.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	code.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	code.custom_minimum_size.y = 57.0
	var display := PanelContainer.new()
	display.mouse_filter = Control.MOUSE_FILTER_IGNORE
	display.add_theme_stylebox_override("panel",HudSkin.screen(8.0))
	body.add_child(display)
	display.add_child(code)
	_add_status_row()
	var choices := HBoxContainer.new()
	body.add_child(choices)
	choices.add_theme_constant_override("separation",7)
	for n in 3:
		var button := Button.new()
		choices.add_child(button)
		button.custom_minimum_size = Vector2(126,88)
		button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		HudSkin.button(button,23)
		button.pressed.connect(key_pressed.emit.bind(n + 1))
		keys.append(button)
	var controls := HBoxContainer.new()
	body.add_child(controls)
	controls.add_theme_constant_override("separation",7)
	for button in [repeat, leave]:
		controls.add_child(button)
		button.custom_minimum_size = Vector2(170,80)
		button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		HudSkin.button(button,19)
	leave.text = "Esc   " + _say("Отойти", "Step away")
	repeat.text = "R   " + _say("Ещё раз", "Show again")
	leave.pressed.connect(cancel.emit)
	repeat.pressed.connect(replay.emit)

func _add_status_row() -> void:
	var row := HBoxContainer.new()
	row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	row.add_theme_constant_override("separation",8)
	body.add_child(row)
	for i in 3:
		var lamp := ColorRect.new()
		lamp.mouse_filter = Control.MOUSE_FILTER_IGNORE
		lamp.custom_minimum_size = Vector2(7.0,7.0)
		lamp.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		row.add_child(lamp)
		_lamps.append(lamp)
	HudSkin.label(_lamp_readout,14,HudSkin.PAPER,true)
	_lamp_readout.custom_minimum_size.x = 98.0
	_lamp_readout.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	row.add_child(_lamp_readout)
	status.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	status.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	row.add_child(status)
	_read_lamps(1)

func _read_lamps(current: int) -> void:
	if _lamp_state == current:
		return
	_lamp_state = current
	var inks := [HudSkin.SIGNAL,HudSkin.FOCUS,HudSkin.ERROR]
	for i in _lamps.size():
		_lamps[i].color = inks[i] if current == i else HudSkin.LAMP_OFF
	_lamp_readout.text = [_say("ВВОД","INPUT"),_say("ОЖИДАНИЕ","WAIT"),_say("СБОЙ","FAULT")][current]

func _say(ru: String, en: String) -> String:
	return en if english else ru

func _symbols(sequence: Array) -> String:
	var letters := PackedStringArray()
	for key in sequence:
		letters.append(SYMBOLS[int(key) - 1])
	return "  ".join(letters)

func render(index: int, t: Dictionary, progress: Dictionary, now: int, actor: String, pending: bool, show_again: bool) -> void:
	var captions: Array = SYMBOLS
	var waiting: bool = now < progress.readyAt
	var inactive := waiting or pending or show_again
	var miss: bool = waiting and progress.miss
	var moves: Array = progress.inputs
	var label := ""
	repeat.visible = false
	status.text = _say("Нажми 1–3 или коснись кнопки", "Press 1–3 or tap a key")
	match t.kind:
		"sequence":
			label = _say("ЭХО", "ECHO")
			var preview := show_again or (waiting and moves.is_empty())
			repeat.visible = not preview
			instruction.text = _say("Запомни знаки слева направо.", "Remember the symbols from left to right.") if preview else _say("Повтори по памяти.", "Repeat from memory.")
			code.text = _symbols(t.sequence) if preview else _symbols(moves) + "  ·".repeat(t.sequence.size() - moves.size())
		"balance":
			label = _say("СВЕТ", "LIGHTS")
			instruction.text = _say("Зажги все три огня. Кнопка меняет состояние отмеченных буквами огней.", "Light all three. Each key flips the lights marked with those letters.")
			captions = ["AB", "ABC", "BC"]
			var bits := Rules.lights(t, moves)
			code.text = ""
			for n in 3:
				code.text += " " + "ABC"[n] + ("+" if bits & (1 << n) else "–") + " "
			status.text = _say("Ходы", "Moves") + "   %d / 12" % moves.size()
		"diagnose":
			label = _say("ЗЕРКАЛО", "MIRROR")
			instruction.text = _say("Найди эти знаки в обратном порядке.", "Find these symbols in reverse order.")
			code.text = _symbols(t.sample)
			captions = []
			for row in t.choices:
				captions.append(_symbols(row).replace(" ", ""))
		"sync":
			label = _say("СИНХРОН", "IN SYNC")
			var p := Rules.pulse(t, progress, now, actor)
			code.text = "·   ·" if waiting else _symbols(p.pair)
			instruction.text = _say("Когда знаки совпадут, нажми такой же. Повтори дважды.", "When the symbols match, press that symbol. Confirm twice.")
			inactive = inactive or p.used
			status.text = "%d / 2   " % moves.size() + (_say("Жди следующую пару", "Wait for the next pair") if p.used else _say("Лови совпадение", "Watch for a match"))
	title.text = "№ %02d     %s      %d / %d" % [index + 1, label, int(progress.stage) + 1, t.stages]
	if miss:
		status.text = _say("Ошибка! Шум слышен издалека.", "Miss! That noise carries far.")
	elif pending:
		status.text = _say("Проверка…", "Checking…")
	var ink := HudSkin.ERROR if miss else HudSkin.MUTED
	if status.get_theme_color("font_color") != ink:
		status.add_theme_color_override("font_color",ink)
	_read_lamps(2 if miss else (1 if inactive else 0))
	for i in 3:
		keys[i].text = "%d     %s" % [i + 1, captions[i]]
		keys[i].disabled = inactive
	visible = true

func _input(event: InputEvent) -> void:
	if not is_visible_in_tree() or not event is InputEventKey or not event.pressed or event.echo:
		return
	var key: Key = event.physical_keycode if event.physical_keycode != 0 else event.keycode
	match key:
		KEY_1, KEY_2, KEY_3:
			var n: int = key - KEY_1
			if not keys[n].disabled:
				key_pressed.emit(n + 1)
		KEY_R:
			if repeat.visible:
				replay.emit()
		KEY_ESCAPE, KEY_W, KEY_A, KEY_S, KEY_D, KEY_UP, KEY_LEFT, KEY_DOWN, KEY_RIGHT:
			cancel.emit()
		_:
			return
	get_viewport().set_input_as_handled()
