extends Node3D
## Physical Solo-only school prop. Contents of the existing map are moved,
## never duplicated. Online and Solo Hunt do not get this interaction.
const Assets := preload("res://scripts/world/SchoolAssets.gd")
const Player := preload("res://scripts/actors/player.gd")
const REACH := 1.90
const DROP_REACH := 2.30
const MASK := 1 | 4
var bodies: Array[RigidBody3D] = []
var _player: Player
var _held: RigidBody3D
var _point := Vector3.ZERO
var _rest := Vector3.ZERO
var _angle := 0.0
var _turning := false
var _turn_age := 0.0
var _turn_load := 0.0


func install(assets: Assets, records: Array, dynamic: bool) -> bool:
	if records.size()!=1:
		return assets.fail("Invalid Solo furniture manifest")
	for record: Dictionary in records:
		var surfaces := assets.read_surfaces(record)
		if surfaces.size()!=record.parts.size() or surfaces.is_empty() or record.hulls.size()!=10:
			return assets.fail("Incomplete Solo furniture mesh")
		if not dynamic:
			# Hunt and the world checker retain the exact authored static face
			# shell. Only Solo Free opts into the practical convex rigid body.
			if not _install_static(assets,record,surfaces): return false
			continue
		if not _install_rigid(assets,record,surfaces): return false
	return true


func _install_static(assets: Assets, record: Dictionary, surfaces: Array) -> bool:
	var body := StaticBody3D.new()
	body.name = "AuthoredSofaStatic"
	body.position = Assets.vector(record.home)
	body.collision_layer = 1
	var faces := PackedVector3Array()
	for i in record.parts.size():
		if record.parts[i].solid:
			var vertices: PackedVector3Array = surfaces[i][0]
			var indices: PackedInt32Array = surfaces[i][6]
			for at in indices: faces.append(vertices[at])
	if faces.size()!=1483*3:
		body.free()
		return assets.fail("Missing authored static sofa collision")
	var exact := ConcavePolygonShape3D.new()
	exact.backface_collision = true
	exact.set_faces(faces)
	var shape := CollisionShape3D.new()
	shape.name = "Surface"
	shape.shape = exact
	body.add_child(shape)
	if not _visuals(body,assets,record,surfaces): return false
	add_child(body)
	return true


func _install_rigid(assets: Assets, record: Dictionary, surfaces: Array) -> bool:
	var body := RigidBody3D.new()
	body.name = "AuthoredSofa"
	body.position = Assets.vector(record.home)
	body.mass = float(record.mass)
	body.collision_layer = 4
	body.collision_mask = 1 | 2 | 4
	body.freeze = true
	body.continuous_cd = true
	# Keep the seat flat while applying torque only around the vertical axis.
	body.axis_lock_angular_x = true
	body.axis_lock_angular_z = true
	body.linear_damp = 1.45
	body.angular_damp = 2.0
	var floor_contact := PhysicsMaterial.new()
	floor_contact.friction = 0.64
	floor_contact.bounce = 0.04
	body.physics_material_override = floor_contact
	for row: Array in record.hulls:
		if row.size()%3 != 0 or row.size() < 12 or row.size() > 372:
			body.free()
			return assets.fail("Malformed furniture collision hull")
		var points := PackedVector3Array()
		for at in range(0,row.size(),3):
			points.append(Vector3(row[at],row[at+1],row[at+2]))
		var hull := ConvexPolygonShape3D.new()
		hull.points = points
		hull.margin = 0.002
		var collider := CollisionShape3D.new()
		collider.shape = hull
		body.add_child(collider)
	if not _visuals(body,assets,record,surfaces): return false
	body.set_meta("author_id",record.id)
	add_child(body)
	bodies.append(body)
	return true


func _visuals(body: Node3D, assets: Assets, record: Dictionary, surfaces: Array) -> bool:
	for i in record.parts.size():
		if assets.add_part(body,record.parts[i],surfaces[i]).get_surface_count()!=1:
			body.free()
			return assets.fail("Broken Solo furniture visual")
	return true


func bind_player(player: Player) -> void:
	release()
	_player = player


func is_gripping() -> bool:
	return is_instance_valid(_held)


func _pick() -> Dictionary:
	if not is_instance_valid(_player) or not _player.enabled or not _player.is_on_floor() or _player.crouched:
		return {}
	var eye := _player.eyes.global_position
	var to := eye - _player.eyes.global_basis.z * REACH
	var ray := PhysicsRayQueryParameters3D.create(eye,to,MASK,[_player.get_rid()])
	var hit := get_world_3d().direct_space_state.intersect_ray(ray)
	if hit.is_empty() or not hit.collider is RigidBody3D: return {}
	return hit if bodies.has(hit.collider as RigidBody3D) else {}


func can_grab() -> bool:
	return not is_gripping() and not _pick().is_empty()


func try_grab() -> bool:
	if is_gripping(): return false
	var hit := _pick()
	if hit.is_empty(): return false
	_held = hit.collider
	_point = _held.to_local(hit.position)
	_rest = hit.position - _player.global_position
	_angle = _held.global_rotation.y
	_turning = false
	_held.freeze = false
	_held.sleeping = false
	_player.furniture_speed = clampf(1.20 - (maxf(20.0,_held.mass) - 20.0)*0.0075,0.72,1.20)
	return true


func release() -> void:
	if is_instance_valid(_player): _player.furniture_speed = 0.0
	_held = null
	_turning = false


func turn(direction: float) -> void:
	if not is_gripping(): return
	var baseline := _angle if _turning else _held.global_rotation.y
	var requested := angle_difference(_held.global_rotation.y,baseline+signf(direction)*PI/4.0)
	_angle = wrapf(_held.global_rotation.y + clampf(requested,-PI/2.0,PI/2.0),-PI,PI)
	_turn_age = 0.0
	_turn_load = 0.0
	_turning = true


func _physics_process(delta: float) -> void:
	if not is_gripping(): return
	if not is_instance_valid(_player) or not _player.enabled or not _player.is_on_floor() or _player.crouched:
		release()
		return
	var contact := _held.to_global(_point)
	var eye := _player.eyes.global_position
	var separation := contact - eye
	if separation.length_squared() > DROP_REACH * DROP_REACH:
		release()
		return
	# If a door or another solid comes between the palm and the sofa, the
	# player cannot retain a grab through it. A near point on the sofa itself
	# is fine because articulated cushions can occlude their own exact anchor.
	var ray := PhysicsRayQueryParameters3D.create(eye,contact,MASK,[_player.get_rid()])
	var obstruction := get_world_3d().direct_space_state.intersect_ray(ray)
	if not obstruction.is_empty() and obstruction.collider != _held:
		release()
		return
	var wish := _player.move_intent
	if wish.length_squared() > 0.002:
		var direction := (_player.global_basis * Vector3(wish.x,0,wish.y)) * Vector3(1,0,1)
		var axis := direction.normalized()
		var stretch := (_player.global_position + _rest - contact) * Vector3(1,0,1)
		var along := stretch.dot(axis)
		var speed := _held.linear_velocity * Vector3(1,0,1)
		# Immediate, bounded traction breaks static friction in either direction;
		# the contact spring corrects drift rather than first having to stretch
		# far enough for the sofa to follow a normal reversal.
		var traction := clampf(direction.length()*15.0 + along*22.0 - speed.dot(axis)*9.0,0.0,16.0)
		var sideways := (stretch - axis*along).limit_length(0.24) * 17.0
		var force := (axis*traction + sideways)*_held.mass
		_held.apply_central_force(force.limit_length(640.0))
	if _turning:
		var remaining := angle_difference(_held.global_rotation.y,_angle)
		var rate := _held.angular_velocity.y
		_turn_age += delta
		if _turn_age > 1.9 or (absf(remaining) < 0.02 and absf(rate) < 0.09):
			_turn_load = 0.0
			_turning = false
		else:
			var desired := clampf(remaining*7.0,-1.25,1.25)
			var error := desired - rate
			# The same 640 N arm effort and 0.56 m torque lever as the existing
			# room grip; nothing accumulated against a wall can survive a release.
			if _turn_load*desired < 0.0: _turn_load = 0.0
			_turn_load = clampf(_turn_load + error * delta * 1800.0,-358.4,358.4)
			_held.apply_torque(Vector3.UP * clampf(error*115.0 + _turn_load,-358.4,358.4))


func _exit_tree() -> void:
	release()
