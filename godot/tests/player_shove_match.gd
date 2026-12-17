extends "res://tests/room_boot_client.gd"
## Private Godot-only Worker, two independent native Godot processes.
## Normal Boot buttons, aim/movement and touch. No clock/pose/score injection.

func _peer() -> Dictionary:
	for entry: Dictionary in room.snapshot.players:
		if entry.id != room.player_id and entry.get("pose") != null: return entry
	return {}


func _physical_touch(index: int, point: Vector2, pressed: bool) -> void:
	var event := InputEventScreenTouch.new()
	event.index = index
	event.position = point
	event.pressed = pressed
	root.push_input(event,true)


func _aim_at(target: Vector3) -> void:
	var local := _player()
	var direction := target - local.global_position
	var turn := wrapf(atan2(-direction.x,-direction.z)-local.rotation.y,-PI,PI)
	var point := Vector2(680,220)
	_physical_touch(6,point,true)
	await process_frame
	var drag := InputEventScreenDrag.new()
	drag.index = 6
	drag.position = point
	drag.relative = Vector2(-turn/(0.0023*1.16),0.0)
	drag.screen_relative = drag.relative
	root.push_input(drag,true)
	await process_frame
	_physical_touch(6,point,false)
	await process_frame


func _approach() -> bool:
	if not await _until(func() -> bool: return not _peer().is_empty() and room.snapshot.game.get("shoveAvailable") == true,15000):
		return false
	var target: Array = _peer().pose
	var point := Vector3(target[0],target[1],target[2])
	var from := _player().global_position
	var toward := Vector3(point.x-from.x,0.0,point.z-from.z).normalized()
	await _aim_at(point)
	if Vector2(from.x-point.x,from.z-point.z).length() > 1.22:
		if not await _walk_to(point-toward*0.90): return false
	return await _until(func() -> bool: return room.shove_action() == "shove" and boot.touch_ui._body_button.visible,4000)


func _play_host() -> bool:
	if not await _approach():
		printerr("Native approach position=",_player().global_position," remote=",_peer().get("pose")," eligible=",room.snapshot.game.get("shoveTargets")," yaw=",_player().rotation.y)
		return false
	await _tap(KEY_G)
	if not await _until(func() -> bool:
		var rival := _peer()
		return not rival.is_empty() and int(rival.get("body",0)) == 4 and room.peers.actors[rival.id].node.clips.assigned_animation == "fall",2500):
		return false
	var chosen: String = _peer().id
	if not await _until(func() -> bool:
		return int(_peer().get("body",0)) != 4 and room.peers.actors[chosen].node.clips.assigned_animation == "getup",4000):
		return false
	if room.shove_action() == "shove": return false
	return true


func _play_guest() -> bool:
	if not await _until(func() -> bool: return _player().get("network_down") and room.snapshot.game.get("myShove") != null,20000):
		return false
	var pos := _player().global_position
	await _tap(KEY_X) # Too early: no accepted stand.
	_key(KEY_W,true)
	await create_timer(0.4).timeout
	_key(KEY_W,false)
	var eyes: Camera3D = _player().get("eyes")
	if not _player().get("network_down") or room.can_move() or pos.distance_to(_player().global_position) > 0.015 \
			or eyes.position.y > 0.36 or absf(eyes.rotation.z) > 0.001:
		return false
	if not await _until(func() -> bool: return room.shove_action() == "rise" and not boot.touch_ui._body_button.disabled,3200):
		return false
	var button: Button = boot.touch_ui._body_button
	var center := button.get_global_rect().get_center()
	_physical_touch(7,center,true)
	await process_frame
	_physical_touch(7,center,false)
	if not await _until(func() -> bool: return not _player().get("network_down") and room.snapshot.game.get("myShove") == null and _ready_player(),2200):
		return false
	var recovered := _player().global_position
	_key(KEY_S,true)
	await create_timer(0.3).timeout
	_key(KEY_S,false)
	return _player().global_position.distance_to(recovered) >= 0.27


func _run() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() != 2 or args[0] != "chaos" or folder.is_empty() or OS.get_environment("NIS_ROOM_TEST_ORIGIN") != "http://127.0.0.1:4696":
		printerr("ROOM_BOOT_FAIL Requires an isolated Godot-only Worker fixture on 4696")
		quit(1)
		return
	mode = args[0]
	role = args[1]
	var host := role == "host"
	root.size = Vector2i(1280,720)
	var entry := load(ProjectSettings.get_setting("application/run/main_scene")) as PackedScene
	boot = entry.instantiate()
	root.add_child(boot)
	current_scene = boot
	room = boot.get_node("RoomSession") as Room
	boot.prefs.reduced = true
	if not await _lobby(host) or (host and not await _click("start")) or not await _until(_grounded.bind(1),35000):
		_failed("lobby/start")
		return
	if not await _until(func() -> bool: return room.snapshot.game.phase == "round" and _ready_player(),24000):
		_failed("round controls")
		return
	# Activate normal touch without moving; host still uses physical G.
	_physical_touch(5,Vector2(740,160),true)
	await process_frame
	_physical_touch(5,Vector2(740,160),false)
	_mark(role + "-ready")
	if not await _await_marker(("guest" if host else "host") + "-ready"):
		_failed("both simultaneous clients")
		return
	if not (await _play_host() if host else await _play_guest()):
		_failed("real shove/get-up")
		return
	_mark(role + "-shove")
	if not await _await_marker(("guest" if host else "host") + "-shove"):
		_failed("remote did not verify")
		return
	if host:
		if not await _await_marker("guest-left") or not await _until(func() -> bool: return _menu().page == "result") or not await _click("back"):
			_failed("host exit")
			return
	else:
		if not await _menu_exit():
			_failed("guest exit")
			return
		_mark("guest-left")
	if not await _until(func() -> bool: return _menu().page == "main" and not room.synchronized() and _player() == null):
		_failed("room cleanup")
		return
	await process_frame
	await process_frame
	print("ROOM_BOOT_PASS ",role," Chaos authority: G shove, peer fall/get-up, frozen victim and touch recovery, no immediate repeat")
	quit(0)
