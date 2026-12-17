extends "res://tests/boot_smoke.gd"
## Launched in two independent processes by room_boot_pair.mjs. Buttons and keys
## use the normal input path. Interrupt one socket, never advance the game clock.
const Room := preload("res://scripts/net/room_session.gd")
const Menu := preload("res://scripts/ui/main_menu.gd")
var room: Room
var mode := ""
var role := ""
var folder := OS.get_environment("NIS_ROOM_TEST_DIR")
var restored := false
var detached := false
var test_origin := Room.DEFAULT
var join_any_mode := false


func _mark(key: String, value := "ok") -> void:
	var file := FileAccess.open(folder.path_join(key), FileAccess.WRITE)
	file.store_string(value)
	file.close()


func _await_marker(key: String) -> bool:
	return await _until(func() -> bool: return FileAccess.file_exists(folder.path_join(key)), 30000)


func _failed(where: String) -> void:
	printerr("ROOM_BOOT_FAIL ", mode, " ", role, " stage=", where, " page=", _menu().page,
		" phase=", room.snapshot.get("game", {}).get("phase", "none"))
	quit(1)


func _listener(info: String) -> void:
	if info == "reconnecting":
		detached = true
	elif info == "connected" and detached:
		restored = true


func _lobby(host: bool) -> bool:
	# Join by code is independent of the picker. Select an intentionally
	# different mode for local Worker guests, but keep LAN baselines intact.
	var chosen := mode
	if not host and join_any_mode: chosen = "seek" if mode == "chaos" else "chaos"
	if not await _click("select_%d" % Menu.MODES.find(chosen)) or not await _click("play"):
		return false
	if chosen == "hunt" and not await _click("connect"):
		return false
	if not await _until(func() -> bool: return _menu().page == "lobby"):
		return false
	_menu().name_field.text = "Test " + role
	_menu().address.text = test_origin
	if host:
		if not await _click("host") or not await _until(func() -> bool: return _menu().page == "wait"):
			return false
		_mark("code", room.code)
		return true
	if not await _await_marker("code"):
		return false
	_menu().invite.text = FileAccess.get_file_as_string(folder.path_join("code"))
	return await _click("join")


func _grounded(round_id: int) -> bool:
	if _menu().page != "game" or not room.synchronized() or not _player() or not _player().is_on_floor():
		return false
	var game: Dictionary = room.snapshot.game
	return game.round == round_id and game.phase in ["prep","round"] and boot.game.director.active != null


func _crouched() -> bool:
	for person: Dictionary in room.snapshot.players:
		if person.id == room.player_id:
			return bool(int(person.get("body", 0)) & 1)
	return false


func _tap(key: Key) -> void:
	_key(key, true)
	await process_frame
	_key(key, false)
	await process_frame


# Walk the flat test court using the game's actual input and acceleration.
func _axis_move(axis: Vector3, target: Vector3, plus: Key, minus: Key) -> bool:
	var distance := (target - _player().global_position).dot(axis)
	if absf(distance) < 0.18:
		return true
	var key := plus if distance > 0.0 else minus
	_key(key, true)
	var reached := await _until(func() -> bool:
		return (target - _player().global_position).dot(axis) * signf(distance) < 0.15, 4000)
	_key(key, false)
	await create_timer(0.26).timeout
	return reached and absf((target - _player().global_position).dot(axis)) < 0.34

func _walk_to(point: Vector3) -> bool:
	if not await _axis_move(_player().global_basis.x, point, KEY_D, KEY_A):
		return false
	return await _axis_move(-_player().global_basis.z, point, KEY_W, KEY_S)

func _film_and_view(host: bool) -> bool:
	if host:
		await _tap(KEY_V)
	if not await _until(func() -> bool: return room.snapshot.game.operators.recording != null):
		return false
	if not host:
		await _tap(KEY_Q)
	else:
		await create_timer(1.6).timeout
		await _tap(KEY_V)
		if not await _until(func() -> bool: return room.snapshot.game.operators.takeCount == 1):
			return false
		await _tap(KEY_X)
	if not await _until(func() -> bool: return room.snapshot.game.phase == "final"):
		return false
	var mode_node: Node = boot.game.director.active
	if mode_node.finder.cinema == null or root.get_camera_3d() != mode_node.finder.cinema:
		return false
	if host:
		await _tap(KEY_1)
	if not await _until(func() -> bool:
		return mode_node.clip.get("frames", []).size() > 2 and room.snapshot.game.operators.clips[0].reviewers == 2):
		return false
	await create_timer(1.1).timeout
	if mode_node.finder.lens.global_position.is_zero_approx():
		return false
	print("ROOM_BOOT_CLIP ", role, " validated frames=", mode_node.clip.frames.size(), " 305 camera active")
	await _tap(KEY_Y)
	return true


func _menu_exit() -> bool:
	if not await _pause() or not await _click("back"):
		return false
	return await _until(func() -> bool:
		return _menu().page == "main" and _player() == null and not room.synchronized() and room.peers == null)


func _run() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() != 2 or folder.is_empty() or not DirAccess.dir_exists_absolute(folder):
		printerr("Use node godot/tests/room_boot_pair.mjs <mode>")
		quit(1)
		return
	var origin := OS.get_environment("NIS_ROOM_TEST_ORIGIN")
	if origin in ["http://127.0.0.1:4691", "http://127.0.0.1:4696"]:
		test_origin = origin
		join_any_mode = true
	elif origin != "" and origin != Room.DEFAULT:
		printerr("ROOM_BOOT_FAIL Native fixture is loopback only")
		quit(1)
		return
	mode = args[0]
	role = args[1]
	var host := role == "host"
	if DisplayServer.get_name() == "headless":
		root.size = Vector2i(1280, 720)
	var entry := load(ProjectSettings.get_setting("application/run/main_scene")) as PackedScene
	boot = entry.instantiate()
	root.add_child(boot)
	current_scene = boot
	room = boot.get_node("RoomSession") as Room
	room.status.connect(_listener)
	if not await _lobby(host):
		_failed("room admission")
		return
	if host:
		if not await _click("start"):
			_failed("owner start")
			return
	if not await _until(_grounded.bind(1), 35000):
		_failed("game startup")
		return
	if not await _until(func() -> bool: return room.snapshot.game.phase == "round" and _ready_player(), 24000):
		_failed("round controls")
		return
	_key(KEY_C, true)
	var replicated := await _until(_crouched, 3000)
	_key(KEY_C, false)
	if not replicated:
		_failed("authority crouch echo")
		return
	_mark(role + "-loaded")
	if not await _await_marker(("guest" if host else "host") + "-loaded"):
		_failed("other game")
		return
	if not host:
		var original := room.socket
		var slot := room.player_id
		var tick := int(room.snapshot.tick)
		room.socket.close(1000, "local interruption")
		if not await _until(func() -> bool:
			return restored and room.socket != original and room.player_id == slot and _grounded(1) and int(room.snapshot.tick) > tick):
			_failed("ticket reconnect")
			return
		_mark("rejoined")
	elif not await _await_marker("rejoined"):
		_failed("waiting for reconnect")
		return
	if mode == "operators":
		if not await _film_and_view(host):
			_failed("record, share and play in 305")
			return
	else:
		# A real voluntary departure ends the two-player round as abandoned.
		# Rejoin from main after the owner sees the authoritative result.
		if not host:
			if not await _menu_exit() or not await _await_marker("final") or not await _lobby(false):
				_failed("return to final")
				return
	if not await _until(func() -> bool: return _menu().page == "result"):
		_failed("result")
		return
	_mark(role + "-result")
	if host:
		_mark("final")
		if not await _await_marker("guest-result") or not await _click("retry"):
			_failed("rematch button")
			return
	if not await _until(_grounded.bind(2), 35000):
		_failed("rematch gameplay")
		return
	_mark(role + "-rematch")
	if not await _await_marker(("guest" if host else "host") + "-rematch"):
		_failed("other rematch")
		return
	# Guest leaves first. The remaining host may already see a result screen.
	if not host:
		if not await _menu_exit():
			_failed("guest cleanup")
			return
		_mark("left")
	else:
		if not await _await_marker("left"):
			_failed("guest cleanup")
			return
		if mode == "operators":
			if not await _menu_exit():
				_failed("host cleanup")
				return
		elif not await _click("back"):
			_failed("exit result")
			return
	if not await _until(func() -> bool: return _menu().page == "main" and not room.synchronized() and _player() == null):
		_failed("clean menu")
		return
	print("ROOM_BOOT_PASS ", role, " ", mode, " display=", DisplayServer.get_name(),
		" lobby, grounded, authority crouch, guest reconnect, result, rematch, menu")
	quit(0)
