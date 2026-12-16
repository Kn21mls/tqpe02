extends SceneTree
## Verified RC07 collision fixture. Positions the player at the real switch;
## does not claim a full route from the menu or a rendered light comparison.
const Power := preload("res://scripts/session/classroom_power.gd")
const World := preload("res://scenes/world/SchoolWorld.tscn")
const Actor := preload("res://scenes/actors/Player.tscn")
const NORMAL := Vector3(Power.K, 0, -Power.K)

func _initialize() -> void:
	_run.call_deferred()

func _run() -> void:
	var school := World.instantiate()
	school.solo = true
	root.add_child(school)
	var player := Actor.instantiate()
	school.add_child(player)
	player.set_physics_process(false)
	var aim: Camera3D = player.eyes
	var start := Power.CENTER + NORMAL * 0.7
	school.track(start)
	var end := Time.get_ticks_msec() + 10000
	while not school.is_ready_at(start):
		if not school.assets.error_message.is_empty() or Time.get_ticks_msec() >= end:
			printerr("CLASSROOM_RC07 could not stream the interaction tile: ", school.assets.error_message)
			quit(1)
			return
		await process_frame
	aim.global_position = start
	aim.look_at(Power.A)
	await physics_frame
	await physics_frame
	var first := Power.aimed(school, player)
	aim.look_at(Power.B)
	var second := Power.aimed(school, player)
	aim.look_at(Power.CENTER + Vector3.UP)
	var misses := not Power.aimed(school, player)
	aim.global_position = Power.CENTER - NORMAL * 0.7
	aim.look_at(Power.CENTER)
	var blocked := not Power.aimed(school, player)
	var circuit := false
	if school.assets.has_method("set_room_305_power"):
		circuit = Power.toggle(school) and not Power.toggle(school)
	var ok := first and second and misses and blocked and circuit
	print("CLASSROOM_RC07 ", "PASS" if ok else "FAIL", " ", [first, second, misses, blocked, circuit])
	quit(0 if ok else 1)
