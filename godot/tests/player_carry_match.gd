extends "res://tests/player_shove_match.gd"
## Three independent clients against the isolated (real) Godot-only Worker.
## Host is the victim; guest is the opposing player; ally requests carry.

func _named(who: String) -> Dictionary:
	for entry: Dictionary in room.snapshot.players:
		if entry.name == "Test " + who and entry.get("pose") != null: return entry
	return {}


func _at(entry: Dictionary) -> Vector3:
	var p: Array = entry.pose
	return Vector3(p[0],p[1],p[2])


func _toward_host() -> bool:
	if not await _until(func() -> bool: return not _named("host").is_empty(),5000): return false
	var goal := _at(_named("host"))
	var from := _player().global_position
	var toward := Vector3(goal.x-from.x,0.0,goal.z-from.z).normalized()
	await _aim_at(goal)
	var room_distance := Vector2(goal.x-from.x,goal.z-from.z).length()
	return room_distance <= 1.18 or await _walk_to(goal-toward*0.91)


func _active() -> bool:
	return room.snapshot.game.get("carryPartner") is String


func _offers() -> Array:
	return room.snapshot.game.get("carryOffers",[])


func _body_touch() -> void:
	var point: Vector2 = boot.touch_ui._body_button.get_global_rect().get_center()
	_physical_touch(7,point,true)
	await process_frame
	_physical_touch(7,point,false)
	await process_frame


func _victim() -> bool:
	if not await _until(func() -> bool: return _player().get("network_down") and _offers().size() == 1 and boot.touch_ui._body_action == "carry_accept",20000):
		return false
	var before := _player().global_position
	await _tap(KEY_N)
	if not await _until(func() -> bool: return _offers().is_empty() and not _active(),2500):
		return false
	if before.distance_to(_player().global_position) > 0.02: return false
	_mark("declined")
	if not await _until(func() -> bool: return room.shove_action() == "carry_accept" and boot.touch_ui._body_action == "carry_accept" and boot.touch_ui._body_button.visible and _offers().size() == 1,11000):
		return false
	await _body_touch()
	if not await _until(func() -> bool: return room.snapshot.game.get("carriedBy") is String and not room.can_move(),3000):
		printerr("touch consent did not reach authority; action=",boot.touch_ui._body_action," offer=",boot._body_offer_id," pending intents=",room.pending.size())
		return false
	await _tap(KEY_X)
	if not _player().get("network_down") or not _active(): return false
	_mark("stand-blocked")
	if not await _until(func() -> bool: return before.distance_to(_player().global_position) > 0.40,7000):
		return false
	var moved := _player().global_position
	if not await _until(func() -> bool: return not _active() and room.shove_action() == "rise",7500):
		return false
	if moved.distance_to(_player().global_position) > 0.65: return false
	await _tap(KEY_X)
	return await _until(func() -> bool: return not _player().get("network_down") and _ready_player(),2500)


func _carrier() -> bool:
	if not await _until(func() -> bool: return int(_named("host").get("body",0)) == 4,15000):
		return false
	if not await _toward_host() or not await _until(func() -> bool: return room.shove_action() == "carry_offer",4000):
		return false
	await _tap(KEY_G)
	if not await _await_marker("declined") or not await _until(func() -> bool: return room.shove_action() == "carry_offer",5500):
		return false
	await _tap(KEY_G)
	if not await _until(func() -> bool: return _active() and _player().get("network_carrying"),3500) or not await _await_marker("stand-blocked"):
		return false
	var start := _player().global_position
	_key(KEY_SHIFT,true)
	_key(KEY_S,true)
	await create_timer(0.42).timeout
	_key(KEY_SHIFT,false)
	_key(KEY_S,false)
	var distance := _player().global_position.distance_to(start)
	if distance < 0.46 or distance > 1.02: return false
	await create_timer(0.30).timeout
	await _tap(KEY_N)
	return await _until(func() -> bool: return not _active() and not _player().get("network_carrying"),4000)


func _opponent() -> bool:
	if not await _toward_host() or not await _until(func() -> bool: return room.shove_action() == "shove",6000):
		return false
	await _tap(KEY_G)
	if not await _until(func() -> bool: return int(_named("host").get("body",0)) == 4,2500):
		return false
	var before := _at(_named("host"))
	if not await _until(func() -> bool: return bool(int(_named("ally").get("body",0)) & 8),14000):
		return false
	if not _offers().is_empty() or _active(): return false
	if not await _until(func() -> bool: return before.distance_to(_at(_named("host"))) > 0.40,7000):
		return false
	return await _until(func() -> bool: return not (int(_named("host").get("body",0)) & 4) and not (int(_named("ally").get("body",0)) & 8),8500)


func _run() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() != 2 or args[0] != "chaos" or folder.is_empty() or OS.get_environment("NIS_ROOM_TEST_ORIGIN") != "http://127.0.0.1:4696":
		printerr("ROOM_BOOT_FAIL Carry fixture is private, loopback only")
		quit(1)
		return
	mode = args[0]
	role = args[1]
	var host := role == "host"
	root.size = Vector2i(1280,720)
	var scene := load(ProjectSettings.get_setting("application/run/main_scene")) as PackedScene
	boot = scene.instantiate()
	root.add_child(boot)
	current_scene = boot
	room = boot.get_node("RoomSession") as Room
	boot.prefs.reduced = true
	if role == "ally" and not await _await_marker("guest-seated"):
		_failed("guest must join first")
		return
	if not await _lobby(host) or not await _until(func() -> bool: return _menu().page == "wait"):
		_failed("normal lobby")
		return
	if role == "guest": _mark("guest-seated")
	if host and (not await _until(func() -> bool: return room.snapshot.players.size() == 3) or not await _click("start")):
		_failed("three-seat start")
		return
	if not await _until(_grounded.bind(1),35000) or not await _until(func() -> bool: return room.snapshot.game.phase == "round" and _ready_player(),24000):
		_failed("round controls")
		return
	_physical_touch(5,Vector2(740,160),true)
	await process_frame
	_physical_touch(5,Vector2(740,160),false)
	_mark(role + "-loaded")
	for peer in ["host","guest","ally"]:
		if not await _await_marker(peer + "-loaded"):
			_failed("all clients playing")
			return
	var verified := false
	match role:
		"host": verified = await _victim()
		"guest": verified = await _opponent()
		"ally": verified = await _carrier()
	if not verified:
		_failed("carry flow, action=" + room.shove_action())
		return
	_mark(role + "-done")
	for peer in ["host","guest","ally"]:
		if not await _await_marker(peer + "-done"):
			_failed("observed end state")
			return
	if role == "ally":
		if not await _menu_exit():
			_failed("ally exit")
			return
		_mark("ally-left")
	elif not await _await_marker("ally-left"):
		_failed("ally left")
		return
	elif role == "guest":
		if not await _menu_exit():
			_failed("guest exit")
			return
	elif not await _until(func() -> bool: return _menu().page == "result") or not await _click("back"):
		_failed("host exit")
		return
	if not await _until(func() -> bool: return room.snapshot.is_empty() and _player() == null):
		_failed("teardown")
		return
	print("ROOM_BOOT_PASS ",role," carry: declined first, accepted via touch, stand blocked during carry, authority moved victim, drop and get-up, no private state to opponent")
	quit(0)
