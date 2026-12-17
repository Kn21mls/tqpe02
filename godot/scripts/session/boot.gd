extends Node

const ClassroomPower := preload("res://scripts/session/classroom_power.gd")
const Budget := preload("res://scripts/session/render_budget.gd")
const Preferences := preload("res://scripts/ui/preferences.gd")
const Menu := preload("res://scripts/ui/main_menu.gd")
const Living := preload("res://scripts/ui/living_school.gd")
const Game := preload("res://scripts/session/game_session.gd")
const GAME := preload("res://scenes/GameSession.tscn")
const TRANSPORT_PATH := "res://scripts/net/room_session.gd"
const FALLBACK := preload("res://scripts/net/room_transport.gd")
const HudSkin := preload("res://scripts/ui/hud_style.gd")
const Feedback := preload("res://scripts/ui/feedback.gd")
const Touch := preload("res://scripts/session/touch_input.gd")

@onready var menu: Menu = $Overlay/MainMenu
@onready var living: Living = $LivingSchool
var prefs := Preferences.new()
var feedback := Feedback.new()
var _joining := false
var _roster_size := 0
var _reconnecting := false
var _last_focus: WeakRef
var _keyboard_feedback := false
var budget := Budget.new()
var _last_frame_usec := 0
var room: Node
var game: Game
var hint_label: Label
var _hint_panel: PanelContainer
var fps_label: Label
var touch_ui: Touch
var _hud: Control
var _tape: ColorRect
var _aim: ColorRect
var _cover_screen: ColorRect
var _cover_mat: ShaderMaterial
var _return_page := "main"
var _network := false
var _started_round := -1
var _pending_click := false
var _was_captured := false
var _capture_guard := 0
var _touch := false
var _inspect_finger := -1
var _hint_until := 0
var _classroom_prompt_at := 0
var _classroom_prompt := ""
var _body_prompt_at := 0
var _body_prompt := ""
var _body_offer_id := -1
var _web_page := ""
var _web_selection := -1
var _web_language := ""
var _web_reduced := false
var _closing := false
var _native_auto_quit := true
const FEEDBACK_CLOSE_MAX_MS := 250

func _web_state() -> void:
	# One hand-off for the HTML entrance. Never drive game state from DOM.
	if not OS.has_feature("web") or (_web_page == menu.page and _web_selection == menu.selected and _web_language == prefs.lang and _web_reduced == prefs.reduced): return
	var doc := JavaScriptBridge.get_interface("document")
	if doc == null: return
	var surface: Variant = doc.getElementById("canvas")
	if surface == null: return
	_web_page = menu.page
	_web_selection = menu.selected
	_web_language = prefs.lang
	_web_reduced = prefs.reduced
	surface.setAttribute("data-nis-mode",Menu.MODES[menu.selected])
	surface.setAttribute("data-nis-reduced",str(prefs.reduced).to_lower())
	surface.setAttribute("data-nis-lang",prefs.lang)
	surface.setAttribute("data-nis-page",menu.page)


func _ready() -> void:
	if OS.has_feature("pc"):
		_native_auto_quit = get_tree().auto_accept_quit
		get_tree().auto_accept_quit = false
		get_tree().root.close_requested.connect(_native_close)
	var transport: Script = load(TRANSPORT_PATH) if ResourceLoader.exists(TRANSPORT_PATH) else FALLBACK
	room = transport.new()
	room.name = "RoomSession"
	add_child(room)
	room.updated.connect(_snapshot)
	room.status.connect(_network_status)
	room.failed.connect(_network_failed)
	if room.has_signal("cover_changed"): room.cover_changed.connect(_cover_changed)
	if room.has_signal("shove_notice"): room.shove_notice.connect(_shove_notice)
	prefs.read()
	menu.prefs = prefs
	menu.action.connect(_action)
	_make_hud()
	_settings()
	add_child(feedback)
	menu.main()

func _settings() -> void:
	prefs.apply(get_viewport())
	budget.configure(prefs.auto_scale,prefs.quality,OS.has_feature("web"))
	_apply_render_scale()
	living.reduced = prefs.reduced
	if is_instance_valid(touch_ui): touch_ui.language = prefs.lang
	if is_instance_valid(game):
		game.apply_settings()
		_apply_player_input_preferences()
	if is_instance_valid(_tape): _tape.visible = prefs.vhs and not prefs.reduced
	_apply_hud_preferences()

func _apply_player_input_preferences() -> void:
	if is_instance_valid(game) and is_instance_valid(game.player):
		game.player.touch_sensitivity = prefs.touch_sensitivity * 0.01
		game.player.move_keys = prefs.movement.duplicate()

func _t(ru: String, en: String) -> String:
	return menu.tr2(ru,en)

func _action(id: String) -> void:
	if _closing: return
	match id:
		"view":
			if living.index != menu.selected: feedback.cue("view")
		"done","back","resume": feedback.cue("back")
		"settings_changed","host","join","language": pass
		_: feedback.cue("yes")
	match id:
		"settings_changed":
			prefs.save()
			_settings()
			if menu.has_method("settings_updated"): menu.call("settings_updated")
		"retry_load":
			if menu.page == "error": _enter_game(false)
		"legacy":
			OS.shell_open("https://nisfiles.vercel.app/welcome.html")
		"view":
			living.select(menu.selected)
		"play":
			match Menu.MODES[menu.selected]:
				"free": _enter_game(false)
				"hunt": menu.pick_hunt()
				_: menu.lobby(room.base)
		"solo":
			_enter_game(false)
		"info":
			menu.info()
		"look":
			living.inspecting = not living.inspecting
			living.offset = Vector2.ZERO
			_inspect_finger = -1
			if living.inspecting: menu.inspect()
			else: menu.main()
		"rooms":
			if menu.selected == 0: menu.choose(1)
			menu.lobby(room.base)
		"connect":
			menu.lobby(room.base)
		"host", "join":
			if _joining or menu.page != "lobby": return
			var address := menu.address.text
			var name_text := menu.name_field.text
			var code_text := menu.invite.text if id == "join" else ""
			if id == "join" and code_text.strip_edges().is_empty():
				feedback.cue("error")
				menu.status(_t("Введи код комнаты.","Enter the room code."))
				return
			_joining = true
			feedback.cue("view")
			room.enter(Menu.MODES[menu.selected],code_text,name_text,address)
		"start":
			room.command({"type":"start"})
		"copy":
			DisplayServer.clipboard_set(room.code)
			menu.status(_t("Код скопирован","Code copied") if DisplayServer.clipboard_get() == room.code else _t("Код комнаты  ","Room code  ") + room.code)
		"resume":
			_resume()
		"retry":
			if _network:
				if room.mode == "operators":
					room.command({"type":"operators-rematch","round":_started_round})
				else: room.command({"type":"start"})
			else: _enter_game(false)
		"back":
			if menu.page in ["lobby","wait","result"] or not room.player_id.is_empty() or is_instance_valid(game):
				_return_to_menu()
			else: menu.main()
		"options":
			_return_page = menu.page
			menu.options()
		"movement_reset":
			menu.capture_movement_slot = -1
			prefs.movement = PackedInt32Array(Preferences.MOVE_DEFAULT)
			prefs.save()
			_apply_player_input_preferences()
			menu.settings_updated()
		"done":
			if _return_page == "pause": menu.pause_menu()
			else: menu.main()
		"language":
			prefs.lang = "en" if prefs.lang == "ru" else "ru"
			prefs.save()
			touch_ui.language = prefs.lang
			feedback.cue("view")
			if menu.page == "options": menu.options()
			else: menu.main()
		"full":
			var full := DisplayServer.window_get_mode() == DisplayServer.WINDOW_MODE_FULLSCREEN
			DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED if full else DisplayServer.WINDOW_MODE_FULLSCREEN)
		_:
			if id.begins_with("movement_bind_") and menu.page == "options":
				menu.capture_movement_slot = int(id.get_slice("_",2))
				menu.refresh_movement_bindings(_t("Нажмите клавишу · Esc отменяет","Press a key · Esc cancels"))
			elif id.begins_with("less_") or id.begins_with("more_"):
				_adjust(id.substr(5),-1 if id.begins_with("less_") else 1)
				if menu.has_method("settings_updated"): menu.call("settings_updated")
				else: menu.options()

func _adjust(key: String, direction: int) -> void:
	match key:
		"volume","ui_volume","ambience_volume","effects_volume","music_volume":
			prefs.set(key,clampi(prefs.get(key) + 5 * direction,0,100))
		"msaa": prefs.msaa = clampi(prefs.msaa+direction,-1,2)
		"fov": prefs.fov = clampi(prefs.fov + 3 * direction,55,95)
		"sensitivity","touch_sensitivity": prefs.set(key,clampi(prefs.get(key) + 10 * direction,25,250))
		"hud_size","hud_opacity":
			prefs.set(key,clampi(prefs.get(key) + direction,0,2))
			prefs.save()
			_apply_hud_preferences()
			return
		"quality","intensity": prefs.set(key,clampi(prefs.get(key) + direction,0,2))
		"reduced","stride_camera","fps","vhs","auto_scale": prefs.set(key,not prefs.get(key))
	prefs.save()
	_settings()

func _enter_game(network: bool) -> void:
	_load_error(false)
	_remove_game()
	_network = network
	living.inspecting = false
	# Start capture while the click has browser activation. If a network start
	# arrives without input, the in-game prompt captures on the next click.
	if not network and not _touch: _capture()
	menu.loading(_t("Загрузка школы…","Loading school…"))
	living.hide()
	var session := GAME.instantiate() as Game
	game = session
	add_child(session)
	session.ready_to_play.connect(_game_ready.bind(session))
	if session.has_signal("download_progress"): session.connect("download_progress", _download_progress.bind(session))
	session.load_failed.connect(_load_failed.bind(session))
	session.hint.connect(_hint)
	session.finished.connect(_result)
	session.lock_controls.connect(_controls)
	session.start(Menu.MODES[menu.selected],prefs,network)

func _download_progress(received: int, total: int, session: Game) -> void:
	if game != session or menu.page != "loading" or total <= 0: return
	var percent := clampi(roundi(100.0*received/total),0,100)
	if percent < 100:
		menu.loading_status(_t("Скачиваю карту · %d%%","Downloading school · %d%%") % percent)
	else:
		menu.loading_status(_t("Загрузка школы…","Loading school…"))

func _game_ready(session: Game) -> void:
	if not is_instance_valid(game) or game != session: return
	if _network and room.has_method("bind_game"):
		room.bind_game(game.world,game.player,game.player.eyes,game.director)
	elif _network:
		_load_failed(_t("Сетевой клиент недоступен.","Room client unavailable."),session)
		return
	if game != session or menu.page == "result" or (game.director.active and game.director.active.ended): return
	menu.clear()
	_hud.show()
	_apply_hud_preferences()
	_apply_player_input_preferences()
	game.set_running(true)
	if is_instance_valid(game.items):
		game.items.open_changed.connect(func(_open: bool) -> void: _refresh_touch())
		game.items.equipped.connect(func(_id: String) -> void: _refresh_touch())
	_apply_render_scale()
	_web_ready(true)
	feedback.cue("start")
	_pending_click = not _touch and Input.mouse_mode != Input.MOUSE_MODE_CAPTURED
	_hint(_t("ЛКМ · захват мыши","Click · capture mouse") if _pending_click else _t("E · действие   Esc · пауза","E · interact   Esc · pause"))
	_refresh_touch()

func _load_failed(reason: String, session: Game) -> void:
	if game != session: return
	var was_online := _network
	_return_to_menu()
	_load_error(true)
	feedback.cue("error")
	var text := _t("Карта не загрузилась. ","The map failed to load. ") + reason
	if was_online: menu.lobby(room.base,text)
	elif menu.has_method("error"): menu.call("error",text)
	else: _hint(text)

func _capture() -> void:
	if _touch or DisplayServer.get_name() == "headless": return
	_capture_guard = Time.get_ticks_msec() + 700
	Input.mouse_mode = Input.MOUSE_MODE_CAPTURED

func _release() -> void:
	_was_captured = false
	if DisplayServer.get_name() != "headless": Input.mouse_mode = Input.MOUSE_MODE_VISIBLE

func _load_error(value: bool) -> void:
	if not OS.has_feature("web"): return
	var document := JavaScriptBridge.get_interface("document")
	var canvas: Variant = document.querySelector("canvas") if document != null else null
	if canvas == null: return
	if value: canvas.setAttribute("data-nis-load-error","true")
	else: canvas.removeAttribute("data-nis-load-error")


func _web_ready(value: bool) -> void:
	if not OS.has_feature("web"): return
	var document := JavaScriptBridge.get_interface("document")
	if document == null: return
	var canvas: Variant = document.querySelector("canvas")
	if canvas == null: return
	if value: canvas.setAttribute("data-nis-ready","true")
	else: canvas.removeAttribute("data-nis-ready")

func _remove_game() -> void:
	_web_ready(false)
	if not is_instance_valid(game): return
	if room.has_method("unbind_game"): room.unbind_game()
	var old := game
	game = null
	old.set_running(false)
	remove_child(old)
	old.queue_free()
	_apply_render_scale()
	touch_ui.player = null

func _return_to_menu() -> void:
	_remove_game()
	_network = false
	_joining = false
	_reconnecting = false
	_roster_size = 0
	_hint("")
	_started_round = -1
	room.leave()
	_release()
	living.show()
	living.shot.make_current()
	menu.main()
	_refresh_touch()

func _pause() -> void:
	if not is_instance_valid(game) or menu.page != "game" or game.controls_locked: return
	game.set_running(false)
	_hint_panel.hide()
	_release()
	menu.pause_menu()
	_refresh_touch()

func _resume() -> void:
	if not is_instance_valid(game): return
	menu.clear()
	game.set_running(true)
	_hint_panel.visible = not hint_label.text.is_empty()
	_capture()
	_pending_click = not _touch and Input.mouse_mode != Input.MOUSE_MODE_CAPTURED
	_refresh_touch()

func _controls(locked: bool) -> void:
	if locked: _release()
	elif is_instance_valid(game) and menu.page == "game":
		_pending_click = not _touch
		if _pending_click: _hint(_t("ЛКМ · захват мыши","Click · capture mouse"))
	_refresh_touch()

func _result(text: String) -> void:
	if not is_instance_valid(game): return
	game.set_running(false)
	_hint_panel.hide()
	_release()
	feedback.cue("end")
	menu.result(text,not _network or room.snapshot.get("owner","") == room.player_id)
	_refresh_touch()

func _snapshot(packet: Dictionary) -> void:
	_joining = false
	var confirmed_mode := Menu.MODES.find(packet.get("mode",""))
	if confirmed_mode >= 0 and confirmed_mode != menu.selected: menu.choose(confirmed_mode)
	var reconnected := _reconnecting
	if reconnected:
		_reconnecting = false
		feedback.cue("join")
		_hint(_t("Связь восстановлена","Reconnected"))
	var phase: String = packet.game.get("phase","")
	var round := int(packet.game.get("round",-1))
	if phase == "wait":
		if is_instance_valid(game): _remove_game()
		_release()
		_hint("")
		_refresh_touch()
		living.show()
		living.shot.make_current()
		if menu.page != "wait": menu.waiting(room.code)
		var count: int = packet.get("players",[]).size()
		if count > _roster_size and not reconnected: feedback.cue("join")
		_roster_size = count
		menu.roster(packet,room.player_id)
	elif phase in ["loading","prep","round"] and (not is_instance_valid(game) or round>_started_round):
		_started_round = round
		_enter_game(true)
	elif phase == "final" and menu.page in ["lobby","loading"] and not is_instance_valid(game):
		menu.result(_t("Матч закончился. Ведущий может начать новый.","The round ended. The host can start another."),false)

func _cover_changed(key: String) -> void:
	if is_instance_valid(game) and _network: game.set_cover(key)

func _network_status(info: String) -> void:
	match info:
		"connecting": menu.status(_t("Подключение…","Connecting…"))
		"reconnecting":
			_reconnecting = true
			var text := _t("Восстанавливаем связь…","Reconnecting…")
			if menu.page == "wait": menu.status(text)
			else: _hint(text)

func _network_failed(reason: String) -> void:
	_joining = false
	_reconnecting = false
	_roster_size = 0
	feedback.cue("error")
	var notices := {
		"address":_t("Проверьте адрес сервера.","Check the server address."),
		"room-version":_t("У этой комнаты другая версия карты.","This room uses a different map version."),
		"room-service-version":_t("Сервер ещё не поддерживает эту карту Godot. Старые комнаты доступны в прежней версии.","The server does not support this Godot map yet. Existing rooms are still in the previous version."),
		"room-mode":_t("Сервер не поддерживает этот режим.","This server does not support the selected mode."),
		"room-unavailable":_t("Проверьте код из 10 символов или создайте комнату.","Check the 10-character code or create a room."),
		"unreachable":_t("Сервис комнат недоступен. Повторите попытку или откройте прежнюю версию.","Room service is offline. Try again or open the previous version."),
	}
	if is_instance_valid(game):
		_remove_game()
		_release()
		living.show()
		living.shot.make_current()
	menu.lobby(room.base,notices.get(reason,_t("Комната недоступна · ","Room unavailable · ") + reason))
	_refresh_touch()

func _make_hud() -> void:
	_hud = Control.new()
	_hud.mouse_filter = Control.MOUSE_FILTER_IGNORE
	$Overlay.add_child(_hud)
	_hud.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_tape = ColorRect.new()
	_tape.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_hud.add_child(_tape)
	_tape.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var tape_mat := ShaderMaterial.new()
	tape_mat.shader = preload("res://shaders/tape.gdshader")
	_tape.material = tape_mat
	_cover_screen = ColorRect.new()
	_cover_screen.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_hud.add_child(_cover_screen)
	_cover_screen.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_cover_mat = ShaderMaterial.new()
	_cover_mat.shader = preload("res://shaders/cover_aperture.gdshader")
	_cover_screen.material = _cover_mat
	_cover_screen.hide()
	_aim = ColorRect.new()
	_aim.color = Color(0.91,0.87,0.76,0.82)
	_aim.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_hud.add_child(_aim)
	_aim.set_anchors_preset(Control.PRESET_CENTER)
	_aim.offset_left = -2.0
	_aim.offset_top = -2.0
	_aim.offset_right = 2.0
	_aim.offset_bottom = 2.0
	hint_label = Label.new()
	hint_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hint_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hint_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	hint_label.add_theme_font_size_override("font_size", 18)
	hint_label.add_theme_color_override("font_color", Color("#e8dec1"))
	hint_label.add_theme_color_override("font_outline_color", Color("#171a16"))
	hint_label.add_theme_constant_override("outline_size", 6)
	hint_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_hint_panel = PanelContainer.new()
	_hint_panel.name = "ContextHint"
	_hint_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_hud.add_child(_hint_panel)
	_hint_panel.set_anchors_and_offsets_preset(Control.PRESET_CENTER_BOTTOM)
	_hint_panel.grow_vertical = Control.GROW_DIRECTION_BEGIN
	_hint_panel.add_child(hint_label)
	_hint_panel.hide()
	get_viewport().size_changed.connect(_layout_hint)
	fps_label = Label.new()
	_hud.add_child(fps_label)
	fps_label.position = Vector2(22,15)
	touch_ui = Touch.new()
	touch_ui.language = prefs.lang
	_hud.add_child(touch_ui)
	touch_ui.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	touch_ui.hide()
	touch_ui.use.connect(_use)
	touch_ui.body_action.connect(_body_action)
	touch_ui.pause.connect(_pause)
	touch_ui.open_items.connect(func() -> void:
		if is_instance_valid(game): game.open_item_wheel())
	touch_ui.throw_item.connect(func() -> void:
		if is_instance_valid(game): game.use_item())
	touch_ui.practice.connect(func() -> void:
		if is_instance_valid(game) and is_instance_valid(game.items) and not game._wheel_open():
			game.items.toggle_practice())
	touch_ui.turn_furniture.connect(func(direction: float) -> void:
		if is_instance_valid(game) and game.has_method("turn_active_furniture"):
			game.call("turn_active_furniture",direction))
	_hud.show()

func _layout_hint() -> void:
	# The panel is centred and grows up when wrapping; leave touch space at the bottom.
	var width := get_viewport().get_visible_rect().size.x
	var half := maxf(0.0,minf(360.0,width * 0.36))
	_hint_panel.offset_left = -half
	_hint_panel.offset_right = half
	_hint_panel.offset_bottom = -76.0
	_hint_panel.offset_top = -76.0 - _hint_panel.get_combined_minimum_size().y

func _set_hint_text(value: String) -> void:
	if hint_label.text == value: return
	hint_label.text = value
	_hint_panel.visible = menu.page == "game" and not value.is_empty()
	_layout_hint()

func _apply_hud_preferences() -> void:
	_hint_panel.add_theme_stylebox_override("panel",HudSkin.hint_panel(prefs,7.0))
	hint_label.add_theme_font_size_override("font_size",prefs.hud_pixels(18))
	_layout_hint()
	if is_instance_valid(game) and is_instance_valid(game.director) and is_instance_valid(game.director.active):
		game.director.active.apply_hud_preferences(prefs)

func _hint(value: String) -> void:
	_set_hint_text(value)
	_hint_until = Time.get_ticks_msec() + 4300

func _refresh_touch() -> void:
	touch_ui.player = game.player if is_instance_valid(game) else null
	var active_mode: Node = game.director.active if is_instance_valid(game) and is_instance_valid(game.director) else null
	touch_ui.mode_actions = active_mode.action_strip if is_instance_valid(active_mode) else null
	var item_ready := is_instance_valid(game) and is_instance_valid(game.items)
	var wheel := item_ready and game.items.wheel_open
	touch_ui.set_items_available(item_ready,game.items.selected if item_ready else "")
	_update_touch_furniture()
	touch_ui.visible = _touch and is_instance_valid(game) and menu.page == "game" and game.running and not game.controls_locked and not wheel

func _update_touch_furniture() -> void:
	var dragging := (is_instance_valid(game) and game.has_method("is_holding_furniture")
		and bool(game.call("is_holding_furniture")))
	touch_ui.set_furniture_active(dragging)

func _use() -> void:
	if is_instance_valid(game):
		game.interact(room)
		_refresh_touch()

func _body_action(action: String) -> void:
	if is_instance_valid(game) and menu.page == "game" and _network and game.running and not game.controls_locked \
			and room.has_method("use_shove_action"):
		room.call("use_shove_action",action,_body_offer_id if action in ["carry_accept","carry_decline"] else -1)


func _shove_notice(kind: String) -> void:
	if not is_instance_valid(game) or menu.page != "game": return
	match kind:
		"shoved": _hint(_t("Соперник сбит с ног","Opponent knocked down"))
		"refused": _hint(_t("Толчок не прошёл","Shove didn't connect"))
		"carry_refused": _hint(_t("Перенос недоступен","Carry unavailable"))
		"blocked": _hint(_t("Нет места, чтобы встать. Попробуй снова.","No room to stand here. Try again."))


func _shove_key() -> int:
	# Preserve an existing G movement binding without double-firing.
	return KEY_H if prefs.movement.has(KEY_G) else KEY_G


func _carry_decline_key() -> int:
	return KEY_M if prefs.movement.has(KEY_N) else KEY_N


func _input(event: InputEvent) -> void:
	if event is InputEventScreenTouch or event is InputEventMouseButton or event is InputEventKey:
		feedback.armed = true
	if event is InputEventKey and event.pressed:
		_keyboard_feedback = true
	elif event is InputEventMouseMotion or event is InputEventMouseButton or event is InputEventScreenTouch:
		_keyboard_feedback = false
	if event is InputEventScreenTouch and not _touch:
		_touch = true
		_release()
		_refresh_touch()
		if touch_ui.has_method("capture_initial_touch"): touch_ui.capture_initial_touch(event)
	if is_instance_valid(game) and menu.page == "game" and game.item_input(event):
		get_viewport().set_input_as_handled()
		return
	if is_instance_valid(game) and menu.page == "game" and _pending_click and event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
		_capture()
		get_viewport().set_input_as_handled()
		return
	if not _touch and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED and is_instance_valid(game) and menu.page == "game" and event is InputEventMouseButton and event.pressed:
		if event.button_index in [MOUSE_BUTTON_LEFT, MOUSE_BUTTON_RIGHT] and game.use_item(event.button_index == MOUSE_BUTTON_RIGHT):
			get_viewport().set_input_as_handled()
			return
	if event is InputEventKey and event.pressed and not event.echo:
		var key: int = event.physical_keycode if event.physical_keycode != 0 else event.keycode
		if menu.page == "options" and menu.capture_movement_slot >= 0:
			get_viewport().set_input_as_handled()
			if key == KEY_ESCAPE:
				menu.capture_movement_slot = -1
				menu.settings_updated()
			elif prefs.bind_movement(menu.capture_movement_slot,key):
				menu.capture_movement_slot = -1
				prefs.save()
				_apply_player_input_preferences()
				menu.settings_updated()
			else:
				menu.refresh_movement_bindings(_t("Клавиша зарезервирована. Выберите другую.","Reserved key. Try another."))
			return
		if menu.page == "game" and _network and room.has_method("shove_action"):
			var body_action: String = room.call("shove_action")
			if key == KEY_X: _body_action("rise")
			elif key == _shove_key(): _body_action("carry_offer" if body_action == "carry_offer" else "shove")
			elif key == KEY_Y and body_action == "carry_accept": _body_action("carry_accept")
			elif key == _carry_decline_key():
				if body_action == "carry_accept": _body_action("carry_decline")
				elif body_action == "carry_cancel": _body_action("carry_cancel")
		match key:
			KEY_ESCAPE:
				if living.inspecting: _action("look")
				elif menu.page == "game":
					if is_instance_valid(game) and game.controls_locked: return
					_pause()
				elif menu.page == "pause": _resume()
				elif menu.page == "options": _action("done")
				elif menu.page != "main": _action("back")
				get_viewport().set_input_as_handled()
			KEY_E:
				if menu.page == "game": _use()
			KEY_P:
				if menu.page == "game" and is_instance_valid(game):
					game.toggle_paper()
					_refresh_touch()
			KEY_ENTER, KEY_KP_ENTER:
				if menu.page == "main" and (not menu.has_method("accepts_play_shortcut") or menu.call("accepts_play_shortcut")):
					get_viewport().set_input_as_handled()
					_action("play")
			KEY_1, KEY_2, KEY_3, KEY_4, KEY_5:
				if menu.page == "main": _select_key(key-KEY_1)
			KEY_UP, KEY_DOWN:
				if menu.page == "main": _select_key(menu.selected + (-1 if key == KEY_UP else 1))
				elif living.inspecting:
					living.offset.y = clampf(living.offset.y + (0.11 if key == KEY_UP else -0.11),-0.52,0.52)
					get_viewport().set_input_as_handled()
			KEY_LEFT, KEY_RIGHT:
				if menu.page == "main": _select_key(menu.selected + (-1 if key == KEY_LEFT else 1))
				elif living.inspecting:
					living.offset.x = clampf(living.offset.x + (0.13 if key == KEY_LEFT else -0.13),-1.25,1.25)
					get_viewport().set_input_as_handled()
func _select_key(index: int) -> void:
	get_viewport().set_input_as_handled()
	menu.choose(index)
	if menu.has_method("focus_selected"): menu.call("focus_selected")

func _unhandled_input(event: InputEvent) -> void:
	if not living.inspecting: return
	if event is InputEventScreenTouch:
		if event.pressed and _inspect_finger < 0: _inspect_finger = event.index
		elif not event.pressed and _inspect_finger == event.index: _inspect_finger = -1
	elif event is InputEventScreenDrag and _inspect_finger == event.index:
		living.offset = (living.offset-event.relative*0.003).clamp(Vector2(-1.25,-0.52),Vector2(1.25,0.52))
	elif event is InputEventMouseMotion and event.device != InputEvent.DEVICE_ID_EMULATION:
		living.offset = (living.offset-event.relative*0.002).clamp(Vector2(-1.25,-0.52),Vector2(1.25,0.52))

func _exit_tree() -> void:
	if OS.has_feature("pc"):
		var tree := get_tree()
		if tree.root.close_requested.is_connected(_native_close): tree.root.close_requested.disconnect(_native_close)
		tree.auto_accept_quit = _native_auto_quit


func prepare_close() -> bool:
	_closing = true
	set_process(false)
	set_process_input(false)
	set_process_unhandled_input(false)
	feedback.begin_shutdown()
	_remove_game()
	if is_instance_valid(room): room.leave()
	_release()
	# stop() requests a mixer fade; direct SceneTree quit may kill the device
	# before it releases the final cue. Keep pumping, with a tight upper bound.
	var tree := get_tree()
	var deadline := Time.get_ticks_msec() + FEEDBACK_CLOSE_MAX_MS
	while is_inside_tree() and not feedback.shutdown_drained() and Time.get_ticks_msec() < deadline:
		await tree.process_frame
	return is_inside_tree() and feedback.shutdown_drained()


func _native_close() -> void:
	if _closing: return
	await prepare_close()
	if is_inside_tree(): get_tree().quit()


func _notification(what: int) -> void:
	if what == NOTIFICATION_APPLICATION_FOCUS_OUT and is_node_ready():
		_inspect_finger = -1
		_pause()

func _apply_render_scale() -> void:
	var viewport := get_viewport()
	var live := is_instance_valid(game) and menu.page in ["game","pause","options","result"]
	var scale := budget.scale() if live else (0.66 if prefs.quality==0 else 1.0)
	if not is_equal_approx(viewport.scaling_3d_scale,scale):
		viewport.scaling_3d_scale = scale
	# Threshold is in output pixels, so account for a reduced 3D render buffer.
	viewport.mesh_lod_threshold = [2.0,1.25,0.85][prefs.quality] * (1.0/scale if live else 1.0)
	if OS.has_feature("web"):
		var document := JavaScriptBridge.get_interface("document")
		var canvas: Variant = document.querySelector("canvas") if document != null else null
		if canvas != null:
			canvas.setAttribute("data-nis-scale",str(roundf(viewport.scaling_3d_scale*100.0)/100.0))
			canvas.setAttribute("data-nis-auto",str(prefs.auto_scale).to_lower())

func _refresh_classroom_prompt(now: int, playing: bool) -> void:
	if not playing or not is_instance_valid(game.player) or not game.running or game.controls_locked \
			or game.online or game.mode != "free" or not game.cover.key.is_empty():
		_classroom_prompt = ""
		_classroom_prompt_at = 0
	elif now >= _classroom_prompt_at:
		_classroom_prompt_at = now + 110
		_classroom_prompt = ""
		if ClassroomPower.aimed(game.world, game.player):
			var on := bool(game.world.get_meta(ClassroomPower.STATE, false))
			var control := _t("Действие","Use") if _touch else "E"
			_classroom_prompt = control + " · " + (_t("выключить свет","turn lights off") if on else _t("включить свет","turn lights on"))
		else:
			_classroom_prompt = game.furniture_action_prompt(_touch)

	if not playing or not _network or game.mode != "chaos" or not game.running or game.controls_locked:
		_body_prompt = ""
		_body_prompt_at = 0
		_body_offer_id = -1
		touch_ui.set_body_action("")
	elif now >= _body_prompt_at:
		_body_prompt_at = now + 110
		var action: String = room.call("shove_action") if room.has_method("shove_action") else ""
		_body_offer_id = int(room.call("carry_offer_id")) if action == "carry_accept" and room.has_method("carry_offer_id") else -1
		touch_ui.set_body_action(action,_body_offer_id)
		match action:
			"carry_offer": _body_prompt = _t("Предложить помощь","Offer a carry") if _touch else OS.get_keycode_string(_shove_key()) + " · " + _t("предложить помощь","offer a carry")
			"carry_accept": _body_prompt = _t("Союзник предлагает перенести тебя","An ally offers to carry you") if _touch else "Y · " + _t("согласиться","accept") + "   " + OS.get_keycode_string(_carry_decline_key()) + " · " + _t("отказаться","decline")
			"carry_cancel": _body_prompt = _t("Перенос союзником","Ally carry") if _touch else OS.get_keycode_string(_carry_decline_key()) + " · " + _t("прекратить перенос","end carry")
			"down": _body_prompt = _t("Ты сбит с ног","Knocked down")
			"rise": _body_prompt = _t("Встать","Get up") if _touch else "X · " + _t("встать","get up")
			"shove": _body_prompt = _t("Толкнуть соперника","Shove opponent") if _touch else \
				OS.get_keycode_string(_shove_key()) + " · " + _t("толкнуть соперника","shove opponent")
			_: _body_prompt = ""
	var down_hint := not _body_prompt.is_empty() and is_instance_valid(game.player) and game.player.network_down
	if now > _hint_until or down_hint:
		_set_hint_text(_body_prompt if not _body_prompt.is_empty() else _classroom_prompt)


func _process(_dt: float) -> void:
	_web_state()
	if menu.visible and feedback.armed and menu.page not in ["game","loading"]:
		var item := get_viewport().gui_get_focus_owner() if _keyboard_feedback else get_viewport().gui_get_hovered_control()
		if item is BaseButton and not item.disabled:
			if not _last_focus or _last_focus.get_ref() != item:
				_last_focus = weakref(item)
				feedback.cue("focus")
		else: _last_focus = null
	else: _last_focus = null
	var now := Time.get_ticks_msec()
	var stamp := Time.get_ticks_usec()
	var elapsed := float(stamp-_last_frame_usec) * 0.000001 if _last_frame_usec > 0 else 0.0
	_last_frame_usec = stamp
	fps_label.visible = prefs.fps
	var playing := is_instance_valid(game) and menu.page == "game"
	if _touch: _update_touch_furniture()
	if budget.sample(elapsed,playing and game.running and not game.controls_locked):
		_apply_render_scale()
	var sheltered := playing and not game.cover.key.is_empty()
	_cover_screen.visible = sheltered and (not game.cover.actual_vents or game.cover.transition_alpha > 0.0)
	if _cover_screen.visible:
		_cover_mat.set_shader_parameter("fallback",not game.cover.actual_vents)
		_cover_mat.set_shader_parameter("transition_alpha",game.cover.transition_alpha)
		_cover_mat.set_shader_parameter("vented",not game.cover.key.begins_with("under:"))
	_aim.visible = playing and not sheltered and not game.controls_locked
	if prefs.fps: fps_label.text = "%d FPS · %d%% 3D" % [Engine.get_frames_per_second(),roundi(get_viewport().scaling_3d_scale*100.0)]
	_refresh_classroom_prompt(now, playing)
	if not is_instance_valid(game): return
	game.network_movement = not _network or (room.has_method("can_move") and room.can_move())
	if menu.page != "game" or game.controls_locked: return
	var captured := Input.mouse_mode == Input.MOUSE_MODE_CAPTURED
	if captured: _pending_click = false
	if _was_captured and not captured and now > _capture_guard and not _touch:
		_pause()
	_was_captured = captured
