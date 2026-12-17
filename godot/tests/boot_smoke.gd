extends SceneTree
## Integration smoke against the configured project entry, not isolated mode fixtures.
## Synthetic mouse/key input, no teleport, mode callback, or network mock.
## Optional: NIS_SMOKE_CAPTURES=/existing/directory under a graphical renderer.
var boot: Node
var failures: int = 0
var successes := PackedStringArray()
var timings: Dictionary = {}
var capture_dir: String = OS.get_environment("NIS_SMOKE_CAPTURES")

func _initialize() -> void:
	_run.call_deferred()

func _check(condition: bool, label: String) -> bool:
	if condition:
		successes.append(label)
	else:
		failures += 1
		push_error("BOOT_SMOKE: " + label)
	return condition

func _until(what: Callable, timeout_ms: int = 10000) -> bool:
	var end := Time.get_ticks_msec() + timeout_ms
	while not bool(what.call()):
		if Time.get_ticks_msec() > end:
			return false
		await process_frame
	return true

func _menu() -> Control:
	return boot.get_node_or_null("Overlay/MainMenu") as Control

func _button(id: String) -> Button:
	var menu := _menu()
	if menu == null:
		return null
	var item := menu.find_child(id, true, false) as Button
	return item if item and item.is_visible_in_tree() and not item.disabled else null

func _click(id: String) -> bool:
	if not await _until(func() -> bool: return _button(id) != null):
		return _check(false, "visible button " + id)
	var point: Vector2 = _button(id).get_global_rect().get_center()
	var motion := InputEventMouseMotion.new()
	motion.position = point
	motion.global_position = point
	root.push_input(motion, true)
	for phase in [true, false]:
		var e := InputEventMouseButton.new()
		e.position = point
		e.global_position = point
		e.button_index = MOUSE_BUTTON_LEFT
		e.button_mask = MOUSE_BUTTON_MASK_LEFT if phase else 0
		e.pressed = phase
		root.push_input(e, true)
		# A native pointer has separate down and up events. Let the GUI
		# commit focus in between rather than synthesizing both in one tick.
		await process_frame
	return true

func _key(key: Key, pressed: bool) -> void:
	var e := InputEventKey.new()
	e.pressed = pressed
	e.keycode = key
	e.physical_keycode = key
	Input.parse_input_event(e)

func _pause() -> bool:
	_key(KEY_ESCAPE, true)
	await process_frame
	_key(KEY_ESCAPE, false)
	return await _until(func() -> bool: return _button("resume") != null)

func _player() -> CharacterBody3D:
	return boot.get_node_or_null("GameSession/Player") as CharacterBody3D

func _ready_player() -> bool:
	var p := _player()
	var w := boot.get_node_or_null("GameSession/SchoolWorld")
	return p != null and w != null and bool(w.call("is_ready_for_play")) and bool(p.get("enabled")) and p.is_on_floor()

func _capture(name_part: String) -> void:
	if capture_dir.is_empty() or DisplayServer.get_name() == "headless":
		return
	await RenderingServer.frame_post_draw
	var picture := root.get_texture().get_image()
	_check(picture != null and picture.save_png(capture_dir.path_join(name_part + ".png")) == OK, "capture " + name_part)

func _exit() -> void:
	if is_instance_valid(boot):
		var held_audio: Node = boot.get("feedback")
		if OS.has_feature("pc"):
			_check(not auto_accept_quit and root.close_requested.is_connected(boot._native_close),
				"the native window close routes through the bounded audio cleanup")
		_check(await boot.prepare_close(), "native quit drains the last UI/score playback before removing the audio device")
		_check(held_audio.shutdown_drained() and not held_audio.cue("yes"),"terminal shutdown cannot enqueue late cues after the final menu")
	print("BOOT_SMOKE ", JSON.stringify({"success": failures == 0, "checks": successes, "failures": failures,
		"renderer": DisplayServer.get_name(), "synthetic_input": true, "load_ms": timings}))
	quit(0 if failures == 0 else 1)

func _run() -> void:
	if DisplayServer.get_name() == "headless":
		root.size = Vector2i(1280, 720)
	var path: String = ProjectSettings.get_setting("application/run/main_scene")
	var configured := load(path) as PackedScene
	if not _check(configured != null, "configured startup scene loads"):
		_exit()
		return
	boot = configured.instantiate()
	root.add_child(boot)
	current_scene = boot
	if not _check(await _until(func() -> bool: return _button("play") != null), "main menu visible"):
		_exit()
		return
	for i in 5:
		_check(_button("select_%d" % i) != null, "mode button %d" % i)
	if not await _click("options"):
		_exit()
		return
	if not _check(await _until(func() -> bool: return _button("done") != null), "settings page opens"):
		_exit()
		return
	for pref in ["volume", "fov", "sensitivity", "quality", "intensity", "reduced", "vhs", "fps"]:
		_check(_button("more_" + pref) != null and _button("less_" + pref) != null, "setting controls " + pref)
	if not await _click("done") or not await _click("select_0"):
		_exit()
		return
	await _capture("01-menu")
	var started_ms := Time.get_ticks_msec()
	if not await _click("play"):
		_exit()
		return
	if not _check(await _until(_ready_player, 25000), "Free starts directly with school collisions and a grounded player"):
		_exit()
		return
	timings["free_menu_to_grounded"] = Time.get_ticks_msec() - started_ms
	var player := _player()
	var camera := root.get_camera_3d()
	_check(camera != null and player.is_ancestor_of(camera), "player camera takes over from Living School")
	await _capture("02-free")
	var from := player.global_position
	_key(KEY_W, true)
	for _i in 32:
		await physics_frame
	_key(KEY_W, false)
	await physics_frame
	var walk_delta := player.global_position - from
	_check(Vector2(walk_delta.x, walk_delta.z).length() > 0.35, "real W input moves from the starting position")
	var free_session := boot.get_node("GameSession")
	var free_items: Node = free_session.get("items")
	_key(KEY_Q, true)
	_check(await _until(func() -> bool: return free_items != null and free_items.get("wheel_open") and player.get("look_blocked"), 1000),
		"Q opens the live Free item wheel and locks mouse look")
	_key(KEY_2, true)
	await process_frame
	_key(KEY_2, false)
	_key(KEY_Q, false)
	_check(await _until(func() -> bool:
		return free_items != null and free_items.get("selected") == "apple" \
			and not free_items.get("wheel_open") and not player.get("look_blocked"), 1000),
		"slot 2 selects apple and releasing Q restores look")
	_key(KEY_P, true)
	await process_frame
	_key(KEY_P, false)
	_check(await _until(func() -> bool: return free_items != null and free_items.get("selected") == "plane", 1000),
		"P still equips the paper plane")
	if not _check(await _pause(), "Escape opens pause"):
		_exit()
		return
	if not await _click("resume"):
		_exit()
		return
	_check(await _until(_ready_player), "resume restores player controls")
	if not _check(await _pause(), "Escape can pause again after resume"):
		_exit()
		return
	if not await _click("back"):
		_exit()
		return
	if not _check(await _until(func() -> bool: return _button("play") != null and _player() == null), "return frees the Free session and restores main menu"):
		_exit()
		return
	if not await _click("select_1") or not await _click("play"):
		_exit()
		return
	started_ms = Time.get_ticks_msec()
	if not await _click("solo"):
		_exit()
		return
	if not _check(await _until(_ready_player, 25000), "Hunt solo enters through mode picker and spawns safely"):
		_exit()
		return
	timings["hunt_confirm_to_grounded"] = Time.get_ticks_msec() - started_ms
	var director: Node = boot.get_node_or_null("GameSession/ModeDirector")
	var mode: Node = director.get("active") if director else null
	_check(mode != null and mode.get_script().resource_path.ends_with("/hunt.gd"), "live Hunt director installed")
	await _capture("03-hunt")
	# The three online-only modes must reach a real lobby, not a fake local match.
	# Test without contacting any server; multiplayer gameplay has separate tests.
	if _check(await _pause(), "Hunt can pause during prep") and await _click("back"):
		for i in range(2, 5):
			if not await _click("select_%d" % i) or not await _click("play"):
				break
			var lobby_visible := await _until(func() -> bool: return _button("host") != null and _button("join") != null)
			if not _check(lobby_visible and _player() == null, "mode %d opens a real room form" % i):
				break
			if not await _click("back"):
				break
	_exit()
