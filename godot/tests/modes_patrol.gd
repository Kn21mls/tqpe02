extends SceneTree
## Integration check: traverse the school from the actual hunter marker,
## through the initially closed doors and stairs, using physics ticks.
const Monitor := preload("res://scripts/modes/monitor_ai.gd")
const School := preload("res://scenes/world/SchoolWorld.tscn")
func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var w := School.instantiate()
	if "solo" in w:
		w.solo = true
	root.add_child(w)
	if not w.markers.has("hunter"):
		push_error("Hunter marker not loaded")
		quit(1)
		return
	for i in 500:
		await process_frame
		if w.is_ready_for_play() and w.zones.pending.is_empty():
			break
	var ai := Monitor.new()
	root.add_child(ai)
	var start: Vector3 = w.markers.hunter
	var target: Vector3 = w.markers["task.0"]
	var spawn: Vector3 = w.spawn_point()
	ai.setup(w, start, PackedVector3Array([target, w.markers["task.4"], w.markers["task.2"]]))
	await physics_frame
	await physics_frame
	var best := 1000.0
	var arrived := false
	var opened := []
	w.door_changed.connect(func(key: String, moving: bool, _at: Vector3) -> void:
		if moving: opened.append(key)
		print("Door ",key,": ",moving))
	for i in 2400:
		await physics_frame
		var old := ai.global_position
		ai.advance(1.0/60, spawn + Vector3.UP * 1.62, spawn, true, false)
		var dist := ai.global_position.distance_to(target)
		best = minf(best, dist)
		if i % 120 == 0:
			print(i / 60, "s   ",ai.global_position," to ", ai.goal," d=", snappedf(dist,0.01)," next=", ai.route[ai.cursor] if ai.cursor<ai.route.size() else null, " b=",ai.bypass)
		if ai.global_position.y < -2 or old.distance_to(ai.global_position) > 0.33:
			push_error("Unexpected fall or warp")
			break
		if best < 0.65:
			arrived = true
			break
	print("Patrol: nearest ",best, " open count ", opened.size())
	ai.step_sound.stop()
	await create_timer(0.10).timeout
	ai.queue_free()
	w.queue_free()
	await process_frame
	await create_timer(0.4).timeout
	quit(0 if arrived and not opened.is_empty() else 1)
