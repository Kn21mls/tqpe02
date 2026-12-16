extends RefCounted
## RC07's existing Classroom 305 rocker pair feeds a single local circuit.
## Authored Three.js and Godot coordinates are identical for this map pin.
const K := 0.7071067811865476
const ROCKER_Y := 9.396
const WALL := 3.792
const CENTER := Vector3((55.86 - WALL) * K, ROCKER_Y, (55.86 + WALL) * K)
const A := Vector3((55.795 - WALL) * K, ROCKER_Y, (55.795 + WALL) * K)
const B := Vector3((55.925 - WALL) * K, ROCKER_Y, (55.925 + WALL) * K)
const STATE := &"classroom_305_power"
const MAX_DISTANCE := 1.8
const AIM_RADIUS := 0.113
const HIT_MARGIN := 0.026


static func aimed(world: Node3D, player: CharacterBody3D) -> bool:
	if not is_instance_valid(world) or not is_instance_valid(player):
		return false
	var camera: Camera3D = player.get("eyes") as Camera3D
	if not is_instance_valid(camera):
		return false
	var origin := camera.global_position
	var direction := -camera.global_basis.z.normalized()
	if (origin.z - origin.x) * K >= WALL - HIT_MARGIN:
		return false
	for target: Vector3 in [A, B]:
		if not within_cone(origin, direction, target):
			continue
		var offset := target - origin
		var ray := PhysicsRayQueryParameters3D.create(origin, target - offset.normalized() * HIT_MARGIN, 1 | 4)
		ray.exclude = [player.get_rid()]
		if world.get_world_3d().direct_space_state.intersect_ray(ray).is_empty():
			return true
	return false


static func within_cone(origin: Vector3, direction: Vector3, target: Vector3) -> bool:
	var offset := target - origin
	var d2 := offset.length_squared()
	var along := direction.dot(offset)
	return d2 >= 0.05 * 0.05 and d2 <= MAX_DISTANCE * MAX_DISTANCE \
		and along > 0.0 and d2 - along * along <= AIM_RADIUS * AIM_RADIUS


static func toggle(world: Node3D) -> bool:
	var next := not bool(world.get_meta(STATE, false))
	world.set_meta(STATE, next)
	world.get("assets").set_room_305_power(next)
	return next
