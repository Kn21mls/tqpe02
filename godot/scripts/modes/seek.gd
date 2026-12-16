extends "res://scripts/modes/mode.gd"
## Search is an explicit, acknowledged room action. No local proximity queries
## against other players, hidden peer transforms or guesses about occupancy.
const Sound := preload("res://scripts/modes/mode_sound.gd")
var shutter := ColorRect.new()
var waiting := Label.new()
var _wait_clock := Label.new()
var knock: AudioStreamPlayer3D
var notice := ""
var until := 0
var covers: Array = []

func begin() -> void:
	shutter.color = HudSkin.STOCK
	shutter.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud.add_child(shutter)
	shutter.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var clock_panel := PanelContainer.new()
	clock_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	shutter.add_child(clock_panel)
	clock_panel.set_anchors_and_offsets_preset(Control.PRESET_CENTER)
	clock_panel.grow_horizontal = Control.GROW_DIRECTION_BOTH
	clock_panel.grow_vertical = Control.GROW_DIRECTION_BOTH
	clock_panel.add_theme_stylebox_override("panel",HudSkin.screen(25.0))
	var readout := VBoxContainer.new()
	readout.mouse_filter = Control.MOUSE_FILTER_IGNORE
	readout.add_theme_constant_override("separation",14)
	clock_panel.add_child(readout)
	readout.add_child(waiting)
	readout.add_child(_wait_clock)
	HudSkin.label(waiting,24,HudSkin.TEXT)
	HudSkin.label(_wait_clock,58,HudSkin.PAPER,true)
	waiting.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_wait_clock.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	shutter.hide()
	knock = Sound.emitter(self, Sound.sample(164.0, 0.35, 0.42), 19.0)
	covers = world.get("interactions").get("covers", [])
	show_action(KEY_Q, say("Слушать", "Listen"), _send.bind("seek-listen"))
	show_action(KEY_R, say("Ложный стук", "Decoy"), _send.bind("seek-decoy"))
	show_action(KEY_F, say("Затаить дыхание", "Hold breath"), _send.bind("seek-hold"))

func _send(intent: String) -> void:
	command.emit({"type":intent})

func _inspectable() -> String:
	if not state.get("seekInspect", false) or state.get("role") != "seeker":
		return ""
	var here := player.global_position
	var best := -1.0
	var selected := ""
	for cover: Dictionary in covers:
		var entry := position3(cover.entry) - Vector3.UP * 1.62
		if absf(entry.y - here.y) > 0.40 or entry.distance_squared_to(here) > 1.55 ** 2:
			continue
		var aim := position3(cover.threshold) - here
		aim.y = 0
		var alignment := -player.global_basis.z.dot(aim.normalized())
		if alignment < 0.55 or alignment <= best:
			continue
		if clear(here + Vector3.UP * 0.92, entry + Vector3.UP * 0.92):
			selected = cover.id
			best = alignment
	return selected

func use() -> bool:
	var key := _inspectable()
	if key.is_empty() or state.get("phase") != "round":
		return false
	command.emit({"type":"seek-inspect", "key":key})
	return true

func update_room() -> void:
	var phase: String = state.get("phase", "")
	var seeker: bool = state.get("role") == "seeker"
	var watching: bool = state.get("seekWatching", false) or me in state.get("caught", [])
	var alive: bool = not watching and phase == "round"
	enabled(KEY_Q, alive and seeker and state.get("seekListen", false))
	enabled(KEY_R, alive and not seeker and state.get("seekDecoy", false))
	enabled(KEY_F, alive and not seeker and state.get("seekHold", false))
	var time := clock_label(int(state.get("seconds", 0)))
	shutter.visible = seeker and phase == "prep"
	if shutter.visible:
		waiting.text = say("Ты ищешь. Дай остальным спрятаться.", "You seek. Let the others hide.")
		_wait_clock.text = time
	if phase == "final":
		var result := say("Ищущий нашёл всех", "The seeker found everyone")
		match state.get("winner"):
			"students": result = say("Время вышло. Победа прячущихся", "Time is up. Hiders win")
			"abandoned": result = say("Матч прерван", "Match interrupted")
		outcome(result + "   ·   " + say("Найдено ", "Found ") + str(state.get("caught", []).size()))
		return
	if watching:
		show_hint(time + say("   Тебя нашли. Жди конца раунда.", "   Found. Wait for the round to end."))
		return
	if phase == "prep":
		show_hint(time + (say("   Найди укрытие. E — спрятаться", "   Find cover. E to hide") if not seeker else ""))
		return
	if not alive:
		return
	var detail := say("Подойди и смотри на игрока", "Face a nearby hider") if seeker else say("Спрячься до конца раунда", "Hide until time runs out")
	if seeker and _inspectable() != "":
		detail = say("E   Проверить укрытие", "E   Inspect cover")
	elif state.get("myCover") is String:
		detail = say("В укрытии   ·   E выйти", "Hidden   ·   E to leave")
	elif state.has("seekKnockSeconds"):
		detail = say("Стук через ", "Knock in ") + str(int(state.seekKnockSeconds))
	match state.get("seekCue", ""):
		"listening": detail = say("Слушаешь… Стой на месте", "Listening… Stay still")
		"quiet": detail = say("Тихо", "Quiet")
		"moved": detail = say("Ты двинулся. Звук потерян", "You moved. Sound lost")
		"sound": detail = say("Рядом что-то слышно", "A sound nearby")
		"warning": detail = say("Кто-то прислушивается", "Someone is listening")
		"held": detail = say("Ты затаил дыхание", "Holding your breath")
	if until > now_ms():
		detail = notice
	var role := say("Ищешь", "Seeker") if seeker else say("Прячешься", "Hider")
	show_hint(time + "   " + role + "   ·   " + detail)

func handle_event(message: Dictionary) -> void:
	if message.get("round", -1) != state.get("round") or state.get("phase") != "round":
		return
	if message.get("action") == "seek-inspect":
		notice = say("Нашёл!", "Found!") if message.get("found", false) else say("Пусто", "Empty")
		until = now_ms() + 1200
	elif message.get("action") == "seek-decoy" and message.get("position") is Array and message.position.size() == 3:
		knock.global_position = position3(message.position)
		knock.volume_db = -3.0 + linear_to_db(clampf(message.get("strength", 1.0), 0.125, 1.0))
		knock.play()
		notice = say("Стук", "A knock") + "   " + bearing(knock.global_position)
		until = now_ms() + 900
