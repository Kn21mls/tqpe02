extends CharacterBody3D

signal stride(where: Vector3, running: bool)
signal landed(where: Vector3)
signal fell
const STANDING_EYE := 1.62
const CROUCHED_EYE := 0.92
@onready var eyes: Camera3D = $Eyes
@onready var shape: CollisionShape3D = $Shape
@onready var body: Node3D = $Body
@onready var _view_body_back: float = body.position.z
var enabled := false
var look_blocked := false:
	set(value):
		look_blocked = value
		if value: _look_tail = Vector2.ZERO
var reduced := false
var stride_camera := true
var sensitivity := 1.0
var touch_sensitivity := 1.0
var move_keys := PackedInt32Array([KEY_W, KEY_A, KEY_S, KEY_D])
var crouched := false
var stamina := 1.0
# Three.js normal Free walking pace. Online and Hunt use their existing profiles.
const FREE_WALK_SPEED := 2.4
const FREE_RUN_SPEED := 4.3
const FREE_CROUCH_SPEED := 1.35
var free_pace := false
var max_speed := 5.65
var forced_speed := 0.0
var furniture_speed := 0.0
var move_intent := Vector2.ZERO
var axis := Vector2.ZERO
var touch_run := false
var touch_jump := false
var touch_low := false
var _walked := 0.0
var _height := STANDING_EYE
var _smoothing := 0.0
var _step := 0.0
var _last_jump := false
var _spent := false
var _free_rest_delay := 0.0
var _look_tail := Vector2.ZERO
var _view_roll := 0.0
var _stride_offset := 0.0
var _stride_blend := 0.0
var _ground_velocity := Vector3.ZERO
var _last_safe := Vector3.ZERO
var _standing := CapsuleShape3D.new()
var network_down := false
var network_carrying := false
var _carried := false
var _carry_anchor := Vector3.INF
var _carry_eye := 0.0
var _fall_age := 0.0
var _fall_eye := STANDING_EYE
var _fall_roll := 0.0
var _rise_time := 0.0

func _ready() -> void:
	_standing.height = 1.76
	_standing.radius = 0.285
	eyes.make_current()

func spawn(pos: Vector3, yaw: float, pitch := 0.0) -> void:
	global_position = pos + Vector3.UP * 0.025
	_last_safe = global_position
	velocity = Vector3.ZERO
	rotation.y = yaw
	eyes.rotation.x = pitch
	_smoothing = 0.0
	_look_tail = Vector2.ZERO
	_view_roll = 0.0
	_stride_offset = 0.0
	_stride_blend = 0.0
	_ground_velocity = Vector3.ZERO
	_walked = 0.0
	_step = 0.0
	eyes.rotation.z = 0.0
	reset_physics_interpolation()

func begin_network_fall(pos: Vector3, yaw: float, impulse: Vector3) -> void:
	spawn(pos,yaw,eyes.rotation.x)
	enabled = false
	network_down = true
	_carry_anchor = Vector3.INF
	_carried = false
	_carry_eye = 0.0
	move_intent = Vector2.ZERO
	axis = Vector2.ZERO
	touch_jump = false
	touch_run = false
	_fall_eye = eyes.position.y
	_fall_age = 0.0
	_fall_roll = clampf(impulse.dot(global_basis.x)*0.04,-0.07,0.07)
	_rise_time = 0.0
	body.gesture("fall",0.6)


func finish_network_fall(pos: Vector3, yaw: float) -> void:
	var before := eyes.position.y
	clear_network_fall()
	spawn(pos,yaw,eyes.rotation.x if reduced else 0.0)
	_fall_eye = before
	_rise_time = 0.0 if reduced else 0.26
	body.gesture("getup",0.55)


func clear_network_fall() -> void:
	network_down = false
	_carried = false
	_carry_anchor = Vector3.INF
	_carry_eye = 0.0
	_fall_roll = 0.0
	_rise_time = 0.0
	eyes.rotation.z = 0.0
	eyes.position.y = _height


func network_stand_pose(feet: Vector3, yaw: float, attempt: int) -> Array:
	# The room rechecks the proposed floor, free standing capsule and trace.
	# Retrying gives a genuinely obstructed landing nearby alternatives only.
	const OFFSETS := [Vector2.ZERO, Vector2(0,0.33),Vector2(0.33,0),Vector2(-0.33,0),Vector2(0,-0.33),
		Vector2(0,0.68),Vector2(0.58,0.42),Vector2(-0.58,0.42),Vector2(0.68,0),Vector2(-0.68,0),
		Vector2(0,-0.68),Vector2(0.65,-0.48),Vector2(-0.65,-0.48)]
	var space := get_world_3d().direct_space_state
	var test_capsule := PhysicsShapeQueryParameters3D.new()
	test_capsule.shape = _standing
	test_capsule.collision_mask = 5
	test_capsule.exclude = [get_rid()]
	for i in OFFSETS.size():
		var offset: Vector2 = OFFSETS[posmod(i + attempt,OFFSETS.size())].rotated(-yaw)
		var point := feet + Vector3(offset.x,0,offset.y)
		var floor := space.intersect_ray(PhysicsRayQueryParameters3D.create(point+Vector3.UP*0.28,point-Vector3.UP*0.23,1))
		if floor.is_empty() or floor.normal.y < 0.61: continue
		point = floor.position
		test_capsule.transform = Transform3D(Basis.IDENTITY,point+Vector3.UP*0.898)
		if not space.intersect_shape(test_capsule,1).is_empty(): continue
		if offset != Vector2.ZERO and not space.intersect_ray(PhysicsRayQueryParameters3D.create(
				feet+Vector3.UP*1.20,point+Vector3.UP*1.20,5)).is_empty(): continue
		return [point.x,point.y,point.z,yaw]
	return []


func follow_network_carry(feet: Vector3, carried: bool) -> void:
	if not network_down or not feet.is_finite(): return
	_carry_anchor = feet + Vector3.UP * 0.025
	_carried = carried
	if not carried: global_position = _carry_anchor


func _present_network_fall(dt: float) -> void:
	_fall_age += dt
	var progress := smoothstep(0.0,0.38,_fall_age) if not reduced else 1.0
	# Only the eye moves, inside the authoritative vertical capsule. A little
	# inertial roll is optional; reduced motion gets a steady, low view.
	if _carry_anchor.is_finite():
		global_position = _carry_anchor if reduced else global_position.lerp(_carry_anchor,1.0-exp(-dt*19.0))
	var lift := 0.43 if _carried else 0.0
	_carry_eye = lift if reduced else move_toward(_carry_eye,lift,dt*2.6)
	eyes.position.y = lerpf(_fall_eye,0.32,progress) + _carry_eye
	eyes.rotation.z = 0.0 if reduced else _fall_roll*sin(PI*progress)
	body.gesture("fall",0.15)
	body.animate(0.0,dt)


func look(relative: Vector2, from_touch := false) -> void:
	if not enabled or look_blocked or network_down: return
	var radians := relative * (-0.0023 * (touch_sensitivity if from_touch else sensitivity))
	if reduced:
		_look_tail = Vector2.ZERO
		_apply_look(radians)
		return
	# Always apply over half of mouse input immediately; soften the tail only.
	# The visible camera's resolved yaw and pitch remain the interaction ray.
	var tail := _look_tail+radians*0.40
	_look_tail = tail.clamp(Vector2(-0.25,-0.20),Vector2(0.25,0.20))
	_apply_look(radians*0.60+tail-_look_tail)

func _apply_look(radians: Vector2) -> void:
	rotation.y = wrapf(rotation.y+radians.x,-PI,PI)
	eyes.rotation.x = clampf(eyes.rotation.x+radians.y,-1.48,1.48)

func _process(dt: float) -> void:
	if look_blocked or network_down: return
	if not enabled or reduced:
		_look_tail = Vector2.ZERO
		_view_roll = 0.0
		eyes.rotation.z = 0.0
		return
	var amount := _look_tail*(1.0-exp(-minf(dt,0.1)*30.0))
	_look_tail -= amount
	_apply_look(amount)
	var lateral := _ground_velocity.dot(global_basis.x)
	var target := clampf(-lateral*0.0035+_look_tail.x*0.055,-0.025,0.025)
	_view_roll = lerpf(_view_roll,target,1.0-exp(-dt*9.0))
	eyes.rotation.z = _view_roll

func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		look(event.screen_relative)

func _set_low(low: bool) -> void:
	if low == crouched:
		return
	if not low:
		var check := PhysicsShapeQueryParameters3D.new()
		check.shape = _standing
		check.transform = Transform3D(Basis.IDENTITY, global_position+Vector3.UP*0.888)
		check.collision_mask = 5
		if not get_world_3d().direct_space_state.intersect_shape(check,1).is_empty():
			return
	crouched = low
	shape.shape.height = 1.08 if low else 1.76
	shape.position.y = shape.shape.height*0.5

func _try_step(motion: Vector3) -> void:
	if motion.length_squared()<0.00001 or not is_on_floor() or velocity.y>0.0:
		return
	var hit := KinematicCollision3D.new()
	if not test_move(global_transform,motion,hit) or hit.get_normal().y>0.60:
		return
	var lift := Vector3.UP*0.29
	if test_move(global_transform,lift):
		return
	var raised := global_transform.translated(lift)
	if test_move(raised,motion):
		return
	if not test_move(raised.translated(motion),Vector3.DOWN*0.315,hit) or hit.get_normal().y<0.61:
		return
	var rise := lift.y+hit.get_travel().y
	if rise > 0.006 and rise <= 0.29:
		global_position.y += rise
		_smoothing -= rise

func read_move_axis() -> Vector2:
	return Vector2(
		float(Input.is_physical_key_pressed(move_keys[3])) - float(Input.is_physical_key_pressed(move_keys[1])),
		float(Input.is_physical_key_pressed(move_keys[2])) - float(Input.is_physical_key_pressed(move_keys[0])))

func _physics_process(dt: float) -> void:
	if network_down:
		_present_network_fall(dt)
		return
	var wish := Vector2.ZERO
	if enabled:
		wish = read_move_axis()
		wish = (wish+axis).limit_length()
		_set_low(Input.is_physical_key_pressed(KEY_CTRL) or Input.is_physical_key_pressed(KEY_C) or touch_low)
	move_intent = wish
	var gripping := furniture_speed > 0.0
	var can_sprint_here := not wish.is_zero_approx() if free_pace else wish.y < -0.2
	var sprint := enabled and not gripping and not network_carrying and not crouched and not _spent and can_sprint_here and (Input.is_physical_key_pressed(KEY_SHIFT) or touch_run)
	if not free_pace:
		stamina = clampf(stamina + dt * (-0.13 if sprint else 0.10),0.0,1.0)
		if stamina <= 0.0 or stamina >= 0.24:
			_spent = stamina <= 0.0
	var pace := FREE_CROUCH_SPEED if crouched else (FREE_RUN_SPEED if sprint else FREE_WALK_SPEED)
	if not free_pace: pace = 1.48 if crouched else (5.65 if sprint else 2.8)
	var speed := minf(max_speed,pace)
	if enabled and forced_speed>0.0 and not crouched:
		speed = minf(forced_speed,6.0)
	if gripping: speed = minf(speed,furniture_speed)
	if network_carrying: speed = minf(speed,2.25)
	var direction := basis * Vector3(wish.x,0,wish.y)
	var acceleration := 24.0 if is_on_floor() else 6.5
	if free_pace and not gripping and enabled:
		acceleration = (FREE_RUN_SPEED / 0.12 if wish.is_zero_approx() else FREE_WALK_SPEED / 0.16) \
			* (1.0 if is_on_floor() else 0.28)
	var horizontal := Vector3(velocity.x,0,velocity.z).move_toward(direction*speed,dt*acceleration)
	velocity.x = horizontal.x
	velocity.z = horizontal.z
	var jump := enabled and (Input.is_physical_key_pressed(KEY_SPACE) or touch_jump)
	touch_jump = false
	var grounded := is_on_floor()
	if grounded and jump and not _last_jump and not crouched and not gripping and not network_carrying:
		velocity.y = 4.25
	elif not grounded:
		velocity.y = maxf(velocity.y-13.5*dt,-32.0)
	_last_jump = jump
	_try_step(horizontal*dt)
	var dropping := velocity.y < -3.0
	var prev := global_position
	move_and_slide()
	if global_position.y < -5.0:
		spawn(_last_safe,rotation.y)
		fell.emit()
		return
	# Drive the rig, footsteps and camera from distance actually travelled,
	# not requested movement. A collision must not "walk" in place.
	var travelled := (global_position-prev) * Vector3(1,0,1)
	if free_pace and enabled:
		_update_free_stamina(dt,sprint and travelled.length_squared() > .003 ** 2)
	var on_ground := is_on_floor()
	_ground_velocity = travelled / dt if on_ground and dt > 0.0 else Vector3.ZERO
	var body_speed := _ground_velocity.length()
	var walking_back := travelled.dot(global_basis.z) > travelled.length()*0.45
	if on_ground:
		if not grounded and dropping:
			body.gesture("land",0.24)
			landed.emit(global_position)
		if get_floor_normal().y>0.96 and global_position.y > -0.1:
			_last_safe = global_position
		if enabled and body_speed > 0.12:
			var distance := travelled.length()
			_walked += distance
			_step = fposmod(_step + distance*(4.6 if crouched else 3.85),TAU)
			var stride_length := 0.60 if crouched else (1.04 if sprint else 0.78)
			if _walked > stride_length:
				_walked = fmod(_walked,stride_length)
				stride.emit(global_position,sprint)
	_smoothing = move_toward(_smoothing,0.0,dt*1.9)
	_height = move_toward(_height,CROUCHED_EYE if crouched else STANDING_EYE,dt*3.6)
	_place_view_body()
	if stride_camera and not reduced:
		var target_bob := (0.004 if crouched else (0.021 if sprint else 0.013)) * clampf(body_speed/2.4,0.0,1.0)
		_stride_blend = lerpf(_stride_blend,target_bob if on_ground and enabled else 0.0,1.0-exp(-dt*10.0))
		var bob := _stride_blend*(0.84*sin(_step)+0.16*sin(2.0*_step))
		_stride_offset = lerpf(_stride_offset,bob,1.0-exp(-dt*27.0))
	else:
		# Comfort setting only: keep real locomotion/footstep phase and step smoothing.
		_stride_blend = 0.0
		_stride_offset = 0.0
	var target_height := _height+_smoothing+_stride_offset
	_rise_time = 0.0 if reduced else maxf(0.0,_rise_time-dt)
	eyes.position.y = lerpf(target_height,_fall_eye,smoothstep(0.0,0.26,_rise_time))
	body.crouched = crouched
	body.airborne = not on_ground
	body.carrying = network_carrying
	body.animate(body_speed,dt,walking_back)


func _update_free_stamina(dt: float, advancing_sprint: bool) -> void:
	# Three.js Free counts movement, not merely the held sprint key.
	if advancing_sprint:
		_free_rest_delay = 1.0
		stamina = maxf(0.0,stamina - dt/6.0)
	else:
		var recovery := maxf(0.0,dt-_free_rest_delay)
		_free_rest_delay = maxf(0.0,_free_rest_delay-dt)
		stamina = minf(1.0,stamina+recovery/9.0)
	if stamina <= 0.0: _spent = true
	if stamina >= .27: _spent = false


func _place_view_body() -> void:
	# Same behind-eye fit as the original view. The grounded crouch
	# clips adjust the visual knees/hips; the body root stays on its floor.
	var duck := inverse_lerp(STANDING_EYE,CROUCHED_EYE,_height)
	body.position.z = _view_body_back+0.18*duck
