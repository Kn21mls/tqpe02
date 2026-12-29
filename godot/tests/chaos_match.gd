extends "res://tests/room_boot_client.gd"
## node godot/tests/room_boot_pair.mjs chaos --objective
## Both legs on the private RC07 W4 room. No teleport, injected command,
## synthetic score or clock adjustment. Only normal buttons and keys.

func _cargo(state: String) -> bool:
	for item: Dictionary in room.snapshot.game.get("items", []):
		if item.state == state and (state != "held" or item.owner == room.player_id):
			return true
	return false

func _play_leg(toss: bool) -> bool:
	var goal: Array = room.snapshot.game.chaosCircuit.goal
	var target := Vector3(goal[0],goal[1],goal[2])
	var forward := -_player().global_basis.z
	var pad := Vector3.INF
	for item: Dictionary in room.snapshot.game.items:
		var point := Vector3(item.p[0],item.p[1],item.p[2])
		if point.distance_squared_to(target) < pad.distance_squared_to(target):
			pad = point
	if not pad.is_finite() or not await _walk_to(pad - forward * 1.1):
		printerr("No clear lane to the pickup")
		return false
	await _tap(KEY_E)
	if not await _until(_cargo.bind("held"), 2000):
		printerr("No authoritative grip; hint=",boot.game.director.active.last_hint)
		return false
	if not await _walk_to(target - forward * (4.12 if toss else 1.35)):
		printerr("Carrier failed to reach release point")
		return false
	await create_timer(0.38).timeout
	await _tap(KEY_Q if toss else KEY_E)
	if toss and not await _until(_cargo.bind("flying"), 1500):
		printerr("No flight snapshot")
		return false
	return true

func _run() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() != 2 or args[0] != "chaos" or folder.is_empty() or Room.DEFAULT != "http://127.0.0.1:4682":
		printerr("Use node godot/tests/room_boot_pair.mjs chaos --objective with private loopback")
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
	if not await _lobby(host) or (host and not await _click("start")) or not await _until(_grounded.bind(1),35000):
		_failed("lobby/startup")
		return
	var totals := {"blue":0,"red":0}
	var previous := ""
	for lap in [1,2]:
		if not await _until(func() -> bool:
			var game: Dictionary = room.snapshot.game
			return game.phase == "round" and game.get("chaosCircuit",{}).get("lap",0) == lap and _ready_player(),50000):
			_failed("leg %d startup" % lap)
			return
		var game: Dictionary = room.snapshot.game
		var mine: bool = host == (lap == 1)
		var team: String = game.team if mine else ("blue" if game.team == "red" else "red")
		var kind: String = game.chaosCircuit.kind
		print("CHAOS_LAP ", lap, " ", kind, " scorer=", team)
		if kind not in ["intercept","toss"] or kind == previous:
			_failed("leg rotation")
			return
		previous = kind
		var toss := kind == "toss"
		if mine and not await _play_leg(toss):
			_failed("actual controls")
			return
		totals[team] += 2 if toss else 1
		if not await _until(func() -> bool:
			var view: Dictionary = room.snapshot.game
			return view.blue == totals.blue and view.red == totals.red and view.chaosCircuit.points == totals[game.team],12000):
			_failed("score: expected %s got %s:%s" % [totals,room.snapshot.game.blue,room.snapshot.game.red])
			return
		print("CHAOS_SCORE ", lap, " ", totals, " personal=",room.snapshot.game.chaosCircuit.points)
	if not await _until(func() -> bool: return _menu().page == "result",50000):
		_failed("natural final")
		return
	var final_state: Dictionary = room.snapshot.game
	var winner := "blue" if totals.blue > totals.red else "red"
	if final_state.winner != winner or final_state.blue != totals.blue or final_state.red != totals.red:
		_failed("winner or duplicate points")
		return
	_mark(role + "-result")
	if host and (not await _await_marker("guest-result") or not await _click("retry")):
		_failed("rematch")
		return
	if not await _until(_grounded.bind(2),35000):
		_failed("round two")
		return
	var next: Dictionary = room.snapshot.game
	if next.blue + next.red != 0 or next.chaosCircuit.points != 0 or next.chaosCircuit.lap != 1 or next.items.size() != 2 or _cargo("held"):
		_failed("rematch reset")
		return
	_mark(role + "-rematch")
	if not await _await_marker(("guest" if host else "host") + "-rematch"):
		_failed("peer reset")
		return
	if host:
		if not await _await_marker("left") or not await _click("back"):
			_failed("owner exit")
			return
	else:
		if not await _menu_exit():
			_failed("guest exit")
			return
		_mark("left")
	if not await _until(func() -> bool: return _menu().page == "main" and not room.synchronized() and _player() == null):
		_failed("teardown")
		return
	print("ROOM_BOOT_PASS ", role, " Chaos W4 objective: scores ",totals," winner=",winner," rematch=2; controls only")
	quit(0)
