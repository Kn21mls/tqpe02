extends Node3D
## Common session boundary. Transport, movement and pause live above this node.
signal hint(text: String)
signal finished(text: String)
signal command(data: Dictionary)
signal lock_controls(locked: bool)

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
	hud.add_child(action_strip)
	action_strip.set_anchors_and_offsets_preset(Control.PRESET_CENTER_RIGHT)
	action_strip.grow_horizontal = Control.GROW_DIRECTION_BEGIN
	action_strip.grow_vertical = Control.GROW_DIRECTION_BOTH
	action_strip.offset_right = -18
	action_strip.offset_left = -18
	begin()

func begin() -> void:
	pass

func say(ru: String, en: String) -> String:
	return en if english else ru

func show_hint(message: String) -> void:
	if last_hint != message:
		last_hint = message
		hint.emit(message)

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
	button.custom_minimum_size = Vector2(104, 45)
	button.focus_mode = Control.FOCUS_NONE
	button.pressed.connect(callback)
	button.visible = false
	button.text = OS.get_keycode_string(key) + "  " + title
	button.add_theme_font_size_override("font_size", 15)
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
