extends "res://tests/boot_smoke.gd"
## Uses the real menu, imported RC07, and bound E input. Starting feet are
## placed at two verified catalogue entries to keep this test deterministic;
## it does not claim to exercise manual navigation or rendered Web pixels.

const LOCKER := "locker:4276:227:1962"
const DESK := "under:desk_laminate_001#mq4a3e"


func _run() -> void:
	root.size = Vector2i(1280,720)
	var path: String = ProjectSettings.get_setting("application/run/main_scene")
	boot = (load(path) as PackedScene).instantiate()
	root.add_child(boot)
	current_scene = boot
	if not await _click("play") or not _check(await _until(_ready_player,25000),"Free loads real RC07"):
		_exit()
		return
	if not await _cycle(LOCKER,false):
		_exit()
		return
	if not await _cycle(LOCKER,true):
		_exit()
		return
	await _cycle(DESK,false)
	_exit()


func _exit() -> void:
	if is_instance_valid(boot):
		current_scene = null
		boot.queue_free()
		await process_frame
		await process_frame
	super._exit()


func _press(key: Key) -> void:
	var event := InputEventKey.new()
	event.keycode = key
	event.physical_keycode = key
	event.pressed = true
	root.push_input(event,true)
	await process_frame
	event = event.duplicate()
	event.pressed = false
	root.push_input(event,true)


func _cycle(id: String, reduced: bool) -> bool:
	var game: Node3D = boot.game
	var player: CharacterBody3D = game.player
	var world: Node3D = game.world
	var cover: RefCounted = game.cover
	var actual: Dictionary = {}
	for record: Dictionary in world.interactions.covers:
		if record.id == id:
			actual = record
			break
	if not _check(actual.has("inside") and (id==DESK or (actual.has("lockerMotion") and actual.has("lockerPeek"))),
			"physical fit " + id):
		return false
	var outside := _p(actual.entry)
	var aim := (_p(actual.threshold)-outside).normalized()
	var inside := _p(actual.inside) if id==DESK else _p(actual.lockerPeek.eye)
	boot.prefs.reduced = reduced
	game.apply_settings()
	player.spawn(outside-Vector3.UP*1.62,atan2(-aim.x,-aim.z),asin(aim.y))
	for _i in 8:
		await physics_frame
	if not _check(await _until(func()->bool: return player.is_on_floor() and world.is_ready_at(outside),15000),
			"fit is grounded and resident " + id):
		return false
	var eyes: Camera3D = player.eyes
	var start := eyes.global_transform
	var feet := player.global_position
	var near := eyes.near
	var fov := eyes.fov
	var target_before: String = cover.target(world,eyes.global_position,-eyes.global_basis.z)
	await _press(KEY_E)
	if cover.key != id:
		var lower := outside
		lower.y = lerpf(_p(actual.threshold).y,outside.y,0.46)
		var approach := PhysicsRayQueryParameters3D.create(start.origin,lower,1|4)
		printerr("cover before E=",target_before," after=",cover.key," feet=",feet,
			" eye=",start.origin," aim=",-start.basis.z," expected=",outside,aim,
			" flags=",game.running,game.controls_locked,player.is_on_floor(),
			" approach=",world.get_world_3d().direct_space_state.intersect_ray(approach))
	if not _check(cover.key==id and cover.busy() and not player.body.visible and not player.is_physics_processing(),
			"real E activates " + id):
		return false
	if not reduced:
		# Repeated interaction cannot reverse an in-flight entrance.
		await _press(KEY_E)
		if not _check(cover.busy() and cover.key==id,"E does not interrupt entrance"):
			return false
		if id==LOCKER:
			# Pause during an ordinary entrance; physics and the eyes both freeze.
			if not _check(await _pause(),"pause during locker entrance"):
				return false
			var paused_pose := eyes.global_transform
			for _i in 6:
				await process_frame
			_check(eyes.global_transform.is_equal_approx(paused_pose) and cover.busy(),"pause freezes locker animation")
			if not await _click("resume"):
				return false
	var sample := false
	var until := Time.get_ticks_msec()+3500
	var feet_held := true
	while cover.busy() and Time.get_ticks_msec()<until:
		var from_start := eyes.global_position.distance_to(start.origin)
		var from_end := eyes.global_position.distance_to(inside)
		sample = sample or (cover.transition_alpha>0.02 if reduced else
			(from_start>0.04 and from_end>0.04 and cover.transition_alpha==0.0))
		feet_held = feet_held and player.global_position.is_equal_approx(feet)
		await process_frame
	_check(feet_held,"capsule stationary during entry")
	await process_frame # Boot's parent HUD updates before its GameSession child.
	if not _check(not cover.busy() and cover.key==id and cover.actual_vents
			and eyes.global_position.distance_to(inside)<0.001 and not boot._cover_screen.visible,
			"eyes inside the actual mesh, no fake overlay " + id):
		return false
	_check(sample,"normal visible easing or reduced-motion fade")
	if id!=DESK:
		var hole := _p(actual.lockerPeek.hole)
		var sight := -eyes.global_basis.z
		_check(absf(eyes.global_position.y-hole.y)<0.001 and absf(sight.y)<0.001 and
			(eyes.global_position+sight*0.055).distance_to(hole)<0.001 and eyes.near < 0.055,
			"eyes level behind the real hole, no clipping")
	_check(not player.enabled and not player.body.visible,"hidden is not an extra free camera or exposed body")
	await _press(KEY_E)
	if not _check(cover.busy() and cover.key==id and not player.body.visible,"exit starts without exposing avatar"):
		return false
	if not _check(await _until(func()->bool: return cover.key.is_empty() and not cover.busy()),
			"E finishes return"):
		return false
	_check(player.body.visible and player.is_physics_processing() and not player.get_meta("hidden_in_cover"),
		"return restores locomotion and body")
	_check(eyes.global_position.distance_to(start.origin)<0.005 and eyes.global_basis.is_equal_approx(start.basis)
		and is_equal_approx(eyes.near,near) and is_equal_approx(eyes.fov,fov),
		"return restores original camera transform, near plane and FOV")
	return _check(player.global_position.distance_to(feet)<0.003,"exit returns to original feet")


static func _p(values: Array) -> Vector3:
	return Vector3(values[0],values[1],values[2])
