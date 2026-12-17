extends Node3D
## Common session boundary. Transport, movement and pause live above this node.
signal hint(text: String)
signal finished(text: String)
signal command(data: Dictionary)
signal lock_controls(locked: bool)

const HudSkin := preload("res://scripts/ui/hud_style.gd")

var world: Node3D
var player: CharacterBody3D
var camera: Camera3D
var english := false
var online := false
var ended := false
var state: Dictionary = {}
var players: Array = []
var me := ""
var server_at := 0
var received_at := 0
var hud := CanvasLayer.new()
var action_strip := VBoxContainer.new()
var _status := PanelContainer.new()
var _status_head := Label.new()
var _status_detail := Label.new()
var actions: Dictionary = {}
var last_hint := ""
var elapsed := 0.0

func setup(level: Node3D, actor: CharacterBody3D, eyes: Camera3D, lang: String, connected: bool) -> void:
	world = level
	player = actor
	camera = eyes
	english = lang.begins_with("en")
	online = connected
	hud.layer = 6
	add_child(hud)
	_setup_status()
	hud.add_child(action_strip)
	HudSkin.context_layout(action_strip,false)
	begin()

func _setup_status() -> void:
	_status.name = "ModeStatus"
	_status.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_status.position = Vector2(22,53)
	_status.custom_minimum_size.x = 410.0
	_status.add_theme_stylebox_override("panel",HudSkin.screen(10.0))
	_status.hide()
	hud.add_child(_status)
	var lines := VBoxContainer.new()
	lines.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lines.add_theme_constant_override("separation",3)
	_status.add_child(lines)
	HudSkin.label(_status_head,19,HudSkin.PAPER,true)
	HudSkin.label(_status_detail,18,HudSkin.TEXT)
	for label in [_status_head,_status_detail]:
		label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		lines.add_child(label)

func apply_hud_preferences(prefs: RefCounted) -> void:
	_status.add_theme_stylebox_override("panel",HudSkin.hint_panel(prefs))
	_status_head.add_theme_font_size_override("font_size",prefs.hud_pixels(19))
	_status_detail.add_theme_font_size_override("font_size",prefs.hud_pixels(18))

func begin() -> void:
	pass

func say(ru: String, en: String) -> String:
	return en if english else ru

func show_hint(message: String) -> void:
	if last_hint != message:
		last_hint = message
		# These are the mode's continuously replaced status summaries, not
		# transient item/door notices owned by GameSession and Boot.
		var lines := message.split("\n",true,1)
		var header := lines[0]
		var detail := lines[1] if lines.size() > 1 else ""
		if detail.is_empty() and not header.is_empty():
			# Hunt and Seek start with their existing clock in a flat string.
			var gap := header.find("   ")
			if gap >= 0 and header.left(gap).contains(":"):
				detail = header.substr(gap).strip_edges()
				header = header.left(gap)
		_status_head.text = header
		_status_detail.text = detail
		_status_detail.visible = not detail.is_empty()
		_status.visible = not message.is_empty()

func outcome(message: String) -> void:
	if ended:
		return
	ended = true
	hud.visible = false
	show_hint("")
	finished.emit(message)

func apply_snapshot(snapshot: Dictionary, my_id: String) -> void:
	if ended:
		return
	state = snapshot.get("game", {})
	players = snapshot.get("players", [])
	me = my_id
	server_at = int(snapshot.get("serverTime", 0))
	received_at = Time.get_ticks_msec()
	update_room()

func update_room() -> void:
	pass

func now_ms() -> int:
	return server_at + Time.get_ticks_msec() - received_at if online else roundi(elapsed * 1000.0)

func clock_label(seconds: int) -> String:
	return "%d:%02d" % [seconds / 60, seconds % 60]

func marker(key: String) -> Vector3:
	return world.get("markers").get(key, Vector3.INF)

func position3(data: Array) -> Vector3:
	return Vector3(data[0], data[1], data[2])

func clear(origin: Vector3, target: Vector3) -> bool:
	var ray := PhysicsRayQueryParameters3D.create(origin, target, 1 | 4)
	ray.hit_from_inside = true
	return get_world_3d().direct_space_state.intersect_ray(ray).is_empty()

func bearing(point: Vector3) -> String:
	var direction := point - camera.global_position
	var angle := atan2(direction.x, -direction.z) + camera.global_rotation.y
	return ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"][posmod(roundi(angle / (PI / 4)), 8)]

func show_action(key: Key, title: String, callback: Callable) -> void:
	var button := Button.new()
	button.custom_minimum_size = Vector2(166,44)
	button.focus_mode = Control.FOCUS_NONE
	button.pressed.connect(callback)
	button.visible = false
	button.text = OS.get_keycode_string(key) + "  " + title
	button.alignment = HORIZONTAL_ALIGNMENT_LEFT
	HudSkin.button(button,17)
	action_strip.add_child(button)
	actions[key] = button

func enabled(key: Key, active: bool) -> void:
	actions[key].visible = active

func _unhandled_key_input(event: InputEvent) -> void:
	if ended or not event is InputEventKey or not event.pressed or event.echo:
		return
	var key: Key = event.physical_keycode if event.physical_keycode != 0 else event.keycode
	if actions.has(key) and actions[key].is_visible_in_tree():
		actions[key].pressed.emit()
		get_viewport().set_input_as_handled()

func stream_focus(fallback: Vector3) -> Vector3:
	return fallback

func use() -> bool:
	return false

func handle_event(_message: Dictionary) -> void:
	pass

func noise(_point: Vector3, _radius: float) -> void:
	pass

func _exit_tree() -> void:
	for source in find_children("*", "AudioStreamPlayer3D", true, false):
		source.stop()
