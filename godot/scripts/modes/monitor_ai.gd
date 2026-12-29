extends CharacterBody3D
## Solo only. The sight cone follows the rig, and hearing stores a sound
## origin. After contact breaks no path query receives the student's position.
const Sound := preload("res://scripts/modes/mode_sound.gd")
const MODEL := "res://scenes/actors/HallMonitor.tscn"
const EYE := Vector3.UP * 1.46
const RADIUS := 0.25
const STEP := 0.25
const REPLAN := 0.65
const SEARCH_TIME := 6.0
const VISION_TICK := 0.125
enum State { PATROL, INVESTIGATE, CHASE, LOST, SEARCH, RECOVER }

var world: Node3D
var rig: Node3D
var step_sound: AudioStreamPlayer3D
var mood := State.PATROL
var goal := Vector3.ZERO
var last_seen := Vector3.ZERO
var patrol := PackedVector3Array()
var patrol_index := 0
var route := PackedVector3Array()
var cursor := 0
var replan_in := 0.0
var age := 0.0
var sight_in := 0.0
var exposure := 0.0
var contact := false
var stumble := 0.0
var bypass := 0
var last_progress := Vector3.ZERO
var stride := 0.0
var door_wait := 0.0
var door_retry := 0.0
var pressure := 0.0
var heard_in := 0.0
var sweep_base := 0.0
var planned_goal := Vector3.INF
var avoiding := Vector3.ZERO
var avoid_for := 0.0

func setup(level: Node3D, spawn: Vector3, waypoints: PackedVector3Array) -> void:
	world = level
	global_position = spawn + Vector3.UP * 0.02
	last_progress = global_position
	patrol = waypoints
	patrol.append(spawn)
	goal = patrol[0]
	collision_layer = 2
	collision_mask = 1 | 4
	floor_snap_length = 0.27
	floor_max_angle = deg_to_rad(50.0)
	floor_constant_speed = true
	var shape := CollisionShape3D.new()
	var capsule := CapsuleShape3D.new()
	capsule.height = 1.75
	capsule.radius = RADIUS
	shape.shape = capsule
	shape.position.y = capsule.height / 2.0
	add_child(shape)
	if ResourceLoader.exists(MODEL):
		rig = (load(MODEL) as PackedScene).instantiate() as Node3D
		add_child(rig)
	step_sound = Sound.emitter(self, Sound.sample(99, 0.23, 0.67), 15.0)
	step_sound.position.y = 0.12

func clear(origin: Vector3, target: Vector3) -> bool:
	var query := PhysicsRayQueryParameters3D.create(origin, target, 1 | 4)
	query.hit_from_inside = true
	return get_world_3d().direct_space_state.intersect_ray(query).is_empty()

func sees(eyes: Vector3) -> bool:
	var delta := eyes - (global_position + EYE)
	if delta.length_squared() > 256.0:
		return false
	if delta.length_squared() > 2.25:
		delta.y = 0
		if -global_basis.z.dot(delta.normalized()) < cos(deg_to_rad(50.0)):
			return false
	return clear(global_position + EYE, eyes)

func hear(source: Vector3, radius: float) -> void:
	if door_wait > 0.0 and source.distance_to(global_position + Vector3.UP) < 2.1:
		return
	if mood in [State.CHASE, State.RECOVER] or radius <= 0.0:
		return
	var ear := global_position + EYE
	if ear.distance_to(source) > radius:
		return
	if not clear(ear, source):
		radius *= 0.24 if absf(ear.y - source.y) > 2.4 else 0.65
	if ear.distance_to(source) <= radius:
		_set_mood(State.INVESTIGATE, source)

func _set_mood(next: State, target: Vector3) -> void:
	if next != mood:
		mood = next
		age = 0.0
		replan_in = 0.0
		bypass = 0
		stumble = 0.0
		avoid_for = 0.0
		sweep_base = rotation.y
		route.clear()
		cursor = 0
	goal = target

func _patrol_next() -> void:
	patrol_index = (patrol_index + 1) % patrol.size()
	_set_mood(State.PATROL, patrol[patrol_index])
	replan_in = 0.0
	age = 0.0
	stumble = 0.0
	bypass = 0

func _think(dt: float, eyes: Vector3, feet: Vector3, hidden: bool, running: bool) -> bool:
	age += dt
	heard_in -= dt
	sight_in -= dt
	if sight_in <= 0.0:
		sight_in = VISION_TICK
		contact = not hidden and sees(eyes) and mood != State.RECOVER
		if contact:
			last_seen = feet
			exposure += VISION_TICK
			if exposure >= 0.5 or mood in [State.CHASE, State.LOST]:
				_set_mood(State.CHASE, last_seen)
		else:
			exposure = 0.0
			if mood == State.CHASE:
				_set_mood(State.LOST, last_seen)
			if not hidden and running and heard_in <= 0.0:
				heard_in = 0.65
				hear(feet + Vector3.UP * 0.18, 12.0)
	var close := global_position.distance_to(feet) < 0.98
	if mood == State.CHASE and contact and close and not hidden and sees(eyes):
		if clear(global_position + Vector3.UP, feet + Vector3.UP):
			return true
	pressure = maxf(0.0, pressure + (dt if mood == State.CHASE else -0.65 * dt))
	if pressure >= 25.0:
		pressure = 0
		_set_mood(State.RECOVER, patrol[patrol.size() - 1])
	var reached := _flat(goal - global_position).length() < 0.55 and absf(goal.y - global_position.y) < 1.7
	match mood:
		State.PATROL:
			if reached:
				_patrol_next()
		State.INVESTIGATE:
			if reached or age >= 7.0:
				_set_mood(State.SEARCH, goal)
		State.LOST:
			if age >= 2.0:
				_set_mood(State.SEARCH, last_seen)
		State.SEARCH:
			if age >= SEARCH_TIME:
				_patrol_next()
		State.RECOVER:
			if age >= 15.0:
				_patrol_next()
	return false

func _flat(v: Vector3) -> Vector3:
	return Vector3(v.x, 0.0, v.z)

func _steer() -> Vector3:
	var here := global_position
	if avoid_for > 0.0:
		return avoiding
	if mood == State.CHASE and contact and absf(goal.y - here.y) < 0.26:
		if here.distance_squared_to(goal) < 12.25 and clear(here + Vector3.UP, goal + Vector3.UP):
			return _flat(goal - here).normalized()
	if replan_in <= 0.0 and (planned_goal.distance_to(goal) > 0.4 or route.is_empty() or bypass > 0):
		planned_goal = goal
		route = world.call("path_between", here, goal)
		cursor = 0
		replan_in = REPLAN if mood in [State.LOST, State.CHASE] else 2.1
	while cursor < route.size() and _flat(route[cursor] - here).length() < 0.24 and absf(route[cursor].y - here.y) < 0.33:
		cursor += 1
	if cursor >= route.size():
		return Vector3.ZERO
	return _flat(route[cursor] - here).normalized()

func _step_up(motion: Vector3) -> bool:
	# Sweep all three legs before moving. A ceiling or a steep landing blocks
	# the entire attempt. Never move through a door, furniture or thin wall.
	if not is_on_floor() or not test_move(global_transform, motion):
		return false
	var rise := Vector3.UP * STEP
	if test_move(global_transform, rise):
		return false
	var wall := KinematicCollision3D.new()
	if test_move(global_transform.translated(rise), motion, wall):
		# The grid can run within centimetres of a rail. Resolve tangentially
		# rather than repeatedly driving the capsule into the same side.
		if absf(wall.get_normal().y) > 0.1:
			return false
		var flat := _flat(wall.get_normal()).normalized()
		motion = motion.slide(flat) + flat * 0.003
		if motion.length() < 0.006 or test_move(global_transform.translated(rise), motion):
			return false
	var landing := KinematicCollision3D.new()
	if not test_move(global_transform.translated(rise + motion), -rise, landing):
		return false
	if landing.get_normal().y < cos(floor_max_angle):
		# A capsule touching a tread edge has a steep contact normal.
		# Confirm a walkable top up ahead without increasing the actual move.
		var probe := motion.normalized() * (RADIUS * 0.73)
		var candidate := global_transform.translated(rise)
		if test_move(candidate, probe) or not test_move(candidate.translated(probe), -rise, landing):
			return false
		if landing.get_normal().y < cos(floor_max_angle):
			return false
	move_and_collide(rise)
	move_and_collide(motion)
	move_and_collide(-rise * 1.1)
	return true

func _open_path(heading: Vector3) -> bool:
	var hand := global_position + Vector3.UP * 1.08
	var side := heading.cross(Vector3.UP) * RADIUS
	var changed := false
	# Look across the width of the capsule, not just its centre. A pair of
	# narrow independent leaves may each require a separate interaction.
	for offset in [0.0, -1.0, 1.0]:
		var origin: Vector3 = hand + side * offset
		var ray := PhysicsRayQueryParameters3D.create(origin, origin + heading * 1.17, 1 | 4)
		var hit := get_world_3d().direct_space_state.intersect_ray(ray)
		var leaf := hit.get("collider") as Node3D
		if not leaf or not leaf.has_method("is_open") or leaf.call("is_open"):
			continue
		if world.call("use_door", origin, heading):
			changed = true
	return changed

func advance(dt: float, eyes: Vector3, feet: Vector3, hidden: bool, running: bool) -> bool:
	if world.has_method("track_actor"):
		world.call("track_actor", global_position)
	if _think(dt, eyes, feet, hidden, running):
		return true
	door_retry -= dt
	door_wait -= dt
	replan_in -= dt
	avoid_for -= dt
	var heading := _steer()
	if door_retry <= 0 and heading != Vector3.ZERO and world.has_method("use_door"):
		door_retry = 0.48
		if _open_path(heading):
			door_wait = 0.59
			door_retry = 2.6
	var speed := 4.6 if mood == State.CHASE else (2.4 if mood in [State.LOST, State.INVESTIGATE, State.RECOVER] else 1.65)
	if heading != Vector3.ZERO:
		rotation.y = lerp_angle(rotation.y, atan2(-heading.x, -heading.z), 1.0 - exp(-dt * 12.0))
	elif mood == State.SEARCH:
		rotation.y = sweep_base + 1.25 * sin(age * 1.75)
	if door_wait > 0.0:
		heading = Vector3.ZERO
	var before := global_position
	var motion := heading * speed * dt
	# Stop at unsupported graph edges. Normal stair drops are shorter than 38 cm.
	if motion != Vector3.ZERO:
		var next := before + motion + heading * 0.14
		if clear(next + Vector3.UP * 0.31, next - Vector3.UP * 0.38):
			motion = Vector3.ZERO
	if motion == Vector3.ZERO or not _step_up(motion):
		velocity = Vector3(motion.x / dt, maxf(-8.0, velocity.y - 18.0 * dt), motion.z / dt)
		move_and_slide()
	var distance := _flat(global_position - before).length()
	if rig and rig.has_method("animate"):
		rig.call("animate", distance / dt, dt)
	stride += distance
	if stride > (1.28 if mood == State.CHASE else 0.88):
		stride = 0
		step_sound.volume_db = -5 if clear(global_position + EYE, eyes) else -14
		step_sound.pitch_scale = 0.94 + 0.1 * cos(age * 6.0)
		if DisplayServer.get_name() != "headless":
			step_sound.play()
	if global_position.distance_to(last_progress) >= 0.28:
		stumble = 0.0
		bypass = 0
		last_progress = global_position
	elif door_wait <= 0.0 and mood != State.SEARCH:
		stumble += dt
		if stumble > 0.95:
			stumble = 0.0
			bypass += 1
			replan_in = 0.0
			var side := heading.cross(Vector3.UP) * (-1.0 if bypass % 2 == 0 else 1.0)
			if bypass <= 2 and side != Vector3.ZERO and not test_move(global_transform, side * 0.47):
				avoiding = side
				avoid_for = 0.29
			elif bypass >= 3:
				if mood == State.PATROL:
					_patrol_next()
				elif mood != State.RECOVER:
					_set_mood(State.SEARCH, global_position)
	return false
