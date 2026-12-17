extends RefCounted
## Uses only registered virtual cover IDs and leaves the capsule on verified floor.
## Local view state never grants authority to the room client.
const Player := preload("res://scripts/actors/player.gd")
var key := ""
var actual_vents := false
var actor: Player
var _eye := Vector3.ZERO
var _yaw := 0.0
var _pitch := 0.0
var _near := 0.1
var _fov := 72.0

func target(world: Node3D, origin: Vector3, direction: Vector3) -> String:
	var best := ""
	var best_score := 0.0
	for record: Dictionary in world.get("interactions").get("covers",[]):
		var entry := _vec(record.entry)
		if entry.distance_squared_to(origin)>2.8 or absf(entry.y-origin.y)>0.96: continue
		var panel := _vec(record.threshold)
		var delta := panel-origin
		var score := delta.normalized().dot(direction) - 0.11*sqrt(delta.length_squared())
		if score < 0.63 or score <= best_score: continue
		var ray := PhysicsRayQueryParameters3D.create(origin,panel,5)
		var obstruction: Dictionary = world.get_world_3d().direct_space_state.intersect_ray(ray)
		if not obstruction.is_empty() and not (obstruction.position as Vector3).is_equal_approx(panel):
			if (obstruction.position as Vector3).distance_to(panel)>0.22: continue
		best = record.id
		best_score = score
	return best

func set_confirmed(world: Node3D, player: Player, next: String) -> bool:
	if key==next: return true
	if not key.is_empty(): exit()
	if next.is_empty(): return true
	for record: Dictionary in world.get("interactions").get("covers",[]):
		if record.id != next: continue
		actor = player
		key = next
		_eye = player.eyes.position
		_yaw = player.rotation.y
		_pitch = player.eyes.rotation.x
		_fov = player.eyes.fov
		_near = player.eyes.near
		player.eyes.near = 0.035
		var entry := _vec(record.entry)
		var threshold := _vec(record.threshold)
		var exit_dir := (entry-threshold)*Vector3(1.0,0.0,1.0)
		if exit_dir.is_zero_approx(): exit_dir = Vector3.FORWARD
		exit_dir = exit_dir.normalized()
		player.set_meta("hidden_in_cover",true)
		player.velocity = Vector3.ZERO
		player.set_physics_process(false)
		player.body.hide()
		player.rotation.y = atan2(-exit_dir.x,-exit_dir.z)
		# The exported static leaf is still opaque. Use a restricted peek
		# just outside the registered threshold, painted through the vents.
		# Do not move the capsule or expose a controllable camera in the hall.
		player.eyes.global_position = threshold + exit_dir * 0.13 + Vector3.UP * 0.11
		player.eyes.fov = 40.0
		player.eyes.rotation.x = 0.0
		var inside: Array = record.get("inside",[])
		actual_vents = inside.size() == 3
		if actual_vents:
			player.eyes.global_position = _vec(inside)
			player.eyes.fov = _fov
			player.eyes.rotation.x = clampf(float(record.get("peekPitch",0.0)),-1.2,1.2)
		return true
	return false

func exit() -> void:
	if is_instance_valid(actor):
		actor.eyes.position = _eye
		actor.rotation.y = _yaw
		actor.eyes.rotation.x = _pitch
		actor.eyes.fov = _fov
		actor.eyes.near = _near
		actor.body.show()
		actor.set_meta("hidden_in_cover",false)
		actor.set_physics_process(true)
	key = ""
	actual_vents = false
	actor = null

func _vec(value: Array) -> Vector3:
	return Vector3(value[0],value[1],value[2])
