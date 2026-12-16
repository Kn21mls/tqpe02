extends SceneTree
## Headless regression: real immutable RC07 profiles, GodotPhysics3D and the
## streamed world scene. Not an FPS measurement or a complete traversal test.
const WORLD := preload("res://scenes/world/SchoolWorld.tscn")
const World := preload("res://scripts/world/SchoolWorld.gd")
const Door := preload("res://scripts/world/Door.gd")
const Assets := preload("res://scripts/world/SchoolAssets.gd")
var failures := 0
var checks := 0


func _initialize() -> void:
	_run.call_deferred()


func _check(valid: bool, label: String) -> bool:
	checks += 1
	if not valid:
		failures += 1
		push_error("RC07: " + label)
	return valid


func _floors(world: World) -> void:
	var space := world.get_world_3d().direct_space_state
	for key: String in world.assets.manifest.floors:
		var p := Assets.vector(world.assets.manifest.floors[key])
		var ray := PhysicsRayQueryParameters3D.create(p + Vector3.UP * 0.16, p + Vector3.DOWN * 0.16, 1)
		var hit := space.intersect_ray(ray)
		_check(not hit.is_empty() and absf(hit.position.y - p.y) < 0.025, "support at " + key)


func _doors(world: World) -> void:
	var independent := 0
	var cracked := 0
	var atrium: Door
	for leaf: Door in world.doors.values():
		if leaf.independent:
			independent += 1
		if not is_zero_approx(leaf.angle):
			cracked += 1
		if not leaf.pair.is_empty() and (not world.solo or leaf.independent):
			atrium = leaf
		var panel := (leaf.get_node("Panel") as CollisionShape3D)
		_check(panel.shape is BoxShape3D and panel.position.x > 0.2, "hinge box " + leaf.key)
	_check(independent == (2 if world.solo else 0), "independent Solo atrium")
	_check(cracked == (3 if world.solo else 0), "Solo default angles")
	if not _check(atrium != null, "paired portal"):
		return
	var panel := atrium.get_node("Panel") as CollisionShape3D
	var front := atrium.closed.basis.z.normalized()
	var origin := panel.global_position + front * 0.30
	_check(world.door_command(origin, -front).get("key") == atrium.key, "raycast matched visible leaf")
	if world.solo:
		_check(world.use_door(origin, -front) and atrium.is_open(), "local toggle")
		_check(not world.doors[atrium.pair].is_open(), "other local leaf unchanged")
		for i in 42:
			await physics_frame
		_check(is_equal_approx(atrium.angle, PI / 2), "timed open")
		atrium.set_side(0, true)
	else:
		world.apply_doors([[atrium.key, 1], [atrium.pair, -1]], true)
		_check(is_equal_approx(atrium.angle, PI / 2) and is_equal_approx(world.doors[atrium.pair].angle, -PI / 2), "mirrored authoritative angles")
		world.apply_doors([], true)
	# Repeated snapshots should never accumulate rotations, even across rejoin.
	for i in 20:
		var sign_dir := 1 if i % 2 == 0 else -1
		atrium.set_side(sign_dir, true)
		_check(is_equal_approx(atrium.angle, sign_dir * PI / 2), "signed open")
		atrium.set_side(0, true)
		_check(atrium.transform.is_equal_approx(atrium.closed), "closed transform")
	var obstruction := StaticBody3D.new()
	var shape := CollisionShape3D.new()
	shape.shape = BoxShape3D.new()
	(shape.shape as BoxShape3D).size = Vector3.ONE * 0.15
	obstruction.add_child(shape)
	obstruction.collision_layer = 4
	obstruction.position = atrium.closed * (Basis(Vector3.UP, PI / 4) * panel.position)
	root.add_child(obstruction)
	await physics_frame
	atrium.set_side(1)
	for i in 42:
		await physics_frame
	_check(atrium.angle > 0.0 and atrium.angle < PI / 4 and not atrium.is_physics_processing(), "object obstructs animated sweep")
	obstruction.queue_free()
	atrium.set_side(0, true)


func _profile(solo: bool) -> void:
	var start := Time.get_ticks_msec()
	var world := WORLD.instantiate() as World
	world.solo = solo
	root.add_child(world)
	while not world.is_ready_for_play() and world.assets.error_message.is_empty() and Time.get_ticks_msec() - start < 35000:
		await process_frame
	if not _check(world.is_ready_for_play(), "boot " + world.assets.error_message):
		world.queue_free()
		return
	var elapsed := Time.get_ticks_msec() - start
	await physics_frame
	var zones := world.zones
	_check(world.doors.size() == (91 if solo else 89), "door count")
	_check(world._door_parts.is_empty(), "door uploads completed")
	_check(world.is_ready_at(world.spawn_point()), "spawn ring complete")
	_check(not world.is_ready_at(Vector3.INF), "invalid placement refused")
	_check(not world.is_ready_at(Vector3(900, 0, 900)), "outside placement refused")
	_check(world.interactions.covers.size() == (371 if solo else 383), "cover count")
	_check(world.path_between(world.spawn_point(), world.markers.hunter).size() > 1, "navigation")
	_check(zones.physical_triangles == int(world.assets.manifest.audit.collisionTriangles), "physical layer")
	_floors(world)
	await _doors(world)
	var old: WeakRef = weakref(zones.resident["4_2"])
	# Move the streaming cursor only, not the player's body. Reversing quickly
	# should cancel stale work; all seven physical support rays must still hit.
	world.track(world.markers["glass-gallery"])
	await process_frame
	var remote := Vector3(117.50, 0, 67.14)
	world.track(remote)
	_check(not world.is_ready_at(remote), "remote spawn not acknowledged before upload")
	for i in 360:
		if world.is_ready_at(remote):
			break
		await process_frame
	_check(world.is_ready_at(remote), "remote spawn ring complete")
	_check(not world.is_ready_at(world.spawn_point()), "boot latch does not hide stale view")
	await physics_frame
	_check(zones.evicted > 0 and old.get_ref() == null, "old render node released")
	_check(zones.resident.size() <= zones.MAX_RESIDENT, "resident budget")
	_floors(world)
	world.track(world.spawn_point())
	for i in 360:
		if zones.resident.has("4_2"):
			break
		await process_frame
	_check(zones.resident.has("4_2") and world.assets.error_message.is_empty(), "spawn tile reloaded")
	print("RC07 solo=", solo, " boot_ms=", elapsed, " doors=", world.doors.size(),
		" covers=", world.interactions.covers.size(), " physics=", zones.physical_triangles,
		" loaded=", zones.loaded, " evicted=", zones.evicted, " resident=", zones.resident.size())
	world.queue_free()
	await process_frame
	await process_frame


func _run() -> void:
	await _profile(false)
	await _profile(true)
	print("WORLD_CHECK checks=", checks, " failures=", failures)
	quit(1 if failures else 0)
