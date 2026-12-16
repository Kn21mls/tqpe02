extends RefCounted
## A cover transition moves only the eyes and the chosen render leaf. The
## player's collision capsule stays on the original verified floor and online
## concealment can only be changed by the authoritative room snapshot.
signal door_motion(at: Vector3, opened: bool)

const Player := preload("res://scripts/actors/player.gd")
const MOTION_TIME := 0.84
const LOCKER_MOTION_TIME := 1.0
const REDUCED_TIME := 0.26
enum Motion { NONE, ENTER, LEAVE }

var key := ""
# True when the real school mesh (not a 2D fallback) frames the hidden view.
var actual_vents := false
var transition_alpha := 0.0
var actor: Player
var _world: Node3D
var _saved_eye := Transform3D.IDENTITY
var _eyes_at_entry := Transform3D.IDENTITY
var _from := Transform3D.IDENTITY
var _inside := Transform3D.IDENTITY
var _tucked := Vector3.ZERO
var _outside := Vector3.ZERO
var _threshold := Vector3.ZERO
var _outward_view := Basis.IDENTITY
var _inward_view := Basis.IDENTITY
var _fov := 72.0
var _near := 0.045
var _body_was_visible := true
var _motion: Motion = Motion.NONE
var _elapsed := 0.0
var _reduced := false
var _fade_crossing := false
var _hinge: Dictionary = {}
var _level_locker := false


func target(world: Node3D, origin: Vector3, direction: Vector3) -> String:
	var best := ""
	var best_score := 0.0
	for record: Dictionary in world.get("interactions").get("covers",[]):
		var entry := _vec(record.entry)
		if entry.distance_squared_to(origin) > 2.8 or absf(entry.y-origin.y) > 0.96:
			continue
		var panel := _vec(record.threshold)
		if ((origin-panel)*Vector3(1,0,1)).dot((entry-panel)*Vector3(1,0,1)) < 0.0:
			continue
		var delta := panel-origin
		var score := delta.normalized().dot(direction) - 0.11*delta.length()
		if score < 0.63 or score <= best_score:
			continue
		var ray := PhysicsRayQueryParameters3D.create(origin,panel,5)
		var obstruction := world.get_world_3d().direct_space_state.intersect_ray(ray)
		if not obstruction.is_empty() and (obstruction.position as Vector3).distance_to(panel) > 0.22:
			continue
		best = record.id
		best_score = score
	return best


func busy() -> bool:
	return _motion != Motion.NONE


func set_fov(value: float) -> void:
	if not is_instance_valid(actor):
		return
	_fov = value
	actor.eyes.fov = _fov if actual_vents else 40.0


func set_confirmed(world: Node3D, player: Player, next: String, animate := true, resume_physics := true) -> bool:
	if key == next:
		return true
	if next.is_empty():
		exit(animate, resume_physics)
		return true
	for record: Dictionary in world.get("interactions").get("covers",[]):
		if record.id != next:
			continue
		# A forced/remote cover replacement is not a local hand-off.
		if not key.is_empty():
			exit(false, false)
		var real_inside: Array = record.get("inside",[])
		var entry := _vec(record.entry)
		var threshold := _vec(record.threshold)
		var outward := (entry-threshold)*Vector3(1,0,1)
		outward = outward.normalized() if not outward.is_zero_approx() else Vector3.FORWARD
		_hinge = record.get("lockerMotion",{})
		var yaw := atan2(-outward.x,-outward.z)
		var real := real_inside.size() == 3
		var staged := animate and real
		var pre_entry := entry
		pre_entry.y = lerpf(threshold.y,entry.y,0.46)
		if staged:
			if not player.is_on_floor():
				return false
			# Align outside the opening first. Never pull the view through a
			# different wall/door just because it saw a sliver of this cover.
			var approach := PhysicsRayQueryParameters3D.create(player.eyes.global_position,pre_entry,1|4)
			if not world.get_world_3d().direct_space_state.intersect_ray(approach).is_empty():
				return false
		actor = player
		_world = world
		key = next
		actual_vents = real
		_saved_eye = player.eyes.transform
		_eyes_at_entry = player.eyes.global_transform
		_fov = player.eyes.fov
		_near = player.eyes.near
		_body_was_visible = player.body.visible
		_threshold = threshold
		_outside = pre_entry
		var peek: Array = record.get("lockerPeek",{}).get("eye",[])
		_level_locker = real and peek.size() == 3 and not _hinge.is_empty()
		_tucked = _vec(real_inside) if real else threshold + outward*0.13 + Vector3.UP*0.11
		var pitch := 0.0 if _level_locker else clampf(float(record.get("peekPitch",0.0)),-1.2,1.2)
		_outward_view = Basis.from_euler(Vector3(0.0,yaw,0.0))
		_inward_view = Basis.from_euler(Vector3(-0.12,yaw+PI,0.0))
		_inside = Transform3D(Basis.from_euler(Vector3(pitch,yaw,0.0)),
			_vec(peek) if _level_locker else _tucked)
		player.set_meta("hidden_in_cover",true)
		player.velocity = Vector3.ZERO
		player.enabled = false
		player.set_physics_process(false)
		player.body.hide()
		if staged:
			# No arbitrary free camera. Only imported, per-cover fitting points
			# supply the path and the local avatar is never rendered in it.
			_begin(Motion.ENTER)
		else:
			player.eyes.global_transform = _inside
			player.eyes.fov = _fov if real else 40.0
			player.eyes.near = 0.028 if real else _near
		return true
	return false


func exit(animate := true, resume_physics := true) -> void:
	if not is_instance_valid(actor):
		return
	if animate and actual_vents:
		if not busy():
			_begin(Motion.LEAVE)
	else:
		_restore(resume_physics)


func _begin(next: Motion) -> void:
	_from = actor.eyes.global_transform
	_motion = next
	_elapsed = 0.0
	_reduced = actor.reduced
	# The old Solo pack still has real vent views, but no swinging leaf.
	# Cover that static-metal crossing only; current assets need no blackout.
	_fade_crossing = _reduced or (_hinge.is_empty() and not key.begins_with("under:"))
	if not _hinge.is_empty():
		door_motion.emit(_threshold,true)


func step(delta: float) -> void:
	if not busy() or not is_instance_valid(actor):
		return
	var duration := REDUCED_TIME if _reduced else (LOCKER_MOTION_TIME if _level_locker else MOTION_TIME)
	_elapsed += clampf(delta,0.0,0.05)
	var p := minf(1.0,_elapsed / duration)
	var entering := _motion == Motion.ENTER
	var goal := _inside if entering else _eyes_at_entry
	if _reduced:
		# No sweeping/turning for motion-sensitive players. The static cut
		# happens during the dark, short envelope, not during a visible pan.
		transition_alpha = _ease(p,0.0,0.35)*(1.0-_ease(p,0.65,1.0))
		if p >= 0.5:
			actor.eyes.global_transform = goal
	else:
		var point := _from.origin
		var basis := _from.basis
		if entering:
			if p < 0.28:
				point = _from.origin.lerp(_outside,_ease(p,0.0,0.28))
			elif p < 0.48:
				point = _outside.lerp(_threshold,_ease(p,0.28,0.48))
			else:
				point = _threshold.lerp(_inside.origin,_ease(p,0.48,0.75))
			if p < 0.43:
				basis = _from.basis.slerp(_inward_view,_ease(p,0.04,0.43))
			else:
				basis = _inward_view.slerp(_inside.basis,_ease(p,0.43,0.93))
		else:
			if p < 0.50:
				point = _from.origin.lerp(_threshold,_ease(p,0.24,0.50))
			elif p < 0.68:
				point = _threshold.lerp(_outside,_ease(p,0.50,0.68))
			else:
				point = _outside.lerp(_eyes_at_entry.origin,_ease(p,0.68,1.0))
			if p < 0.60:
				basis = _from.basis.slerp(_outward_view,_ease(p,0.03,0.60))
			else:
				basis = _outward_view.slerp(_eyes_at_entry.basis,_ease(p,0.60,1.0))
		if _level_locker:
			point = _locker_path(p,entering)
			# Get through the leaf at the lower, verified threshold. Only
			# then lean forward to the high eye point behind a closed door.
			_set_swing(_ease(p,0.01,0.24)*(1.0-_ease(p,0.64,0.94)) if entering
				else _ease(p,0.10,0.34)*(1.0-_ease(p,0.71,0.98)))
		else:
			_set_swing(_ease(p,0.01,0.26)*(1.0-_ease(p,0.70,0.98)))
		actor.eyes.global_transform = Transform3D(basis,point)
		if _fade_crossing:
			transition_alpha = _ease(p,0.28,0.43)*(1.0-_ease(p,0.69,0.84))
	actor.eyes.near = lerpf(_near,0.028,_ease(p,0.03,0.36)) if entering else lerpf(0.028,_near,_ease(p,0.60,1.0))
	if p < 1.0:
		return
	transition_alpha = 0.0
	_motion = Motion.NONE
	actor.eyes.global_transform = goal
	if not _hinge.is_empty():
		_set_swing(0.0)
		door_motion.emit(_threshold,false)
	if not entering:
		_restore(true)


func _locker_path(p: float, entering: bool) -> Vector3:
	if entering:
		if p < 0.23: return _from.origin.lerp(_outside,_ease(p,0.0,0.23))
		if p < 0.41: return _outside.lerp(_threshold,_ease(p,0.23,0.41))
		if p < 0.60: return _threshold.lerp(_tucked,_ease(p,0.41,0.60))
		return _tucked.lerp(_inside.origin,_ease(p,0.60,1.0))
	if p < 0.33: return _from.origin.lerp(_tucked,_ease(p,0.0,0.33))
	if p < 0.55: return _tucked.lerp(_threshold,_ease(p,0.33,0.55))
	if p < 0.72: return _threshold.lerp(_outside,_ease(p,0.55,0.72))
	return _outside.lerp(_eyes_at_entry.origin,_ease(p,0.72,1.0))


func _restore(resume_physics: bool) -> void:
	_set_swing(0.0)
	actor.eyes.transform = _saved_eye
	actor.eyes.fov = _fov
	actor.eyes.near = _near
	actor.body.visible = _body_was_visible
	actor.set_meta("hidden_in_cover",false)
	actor.set_physics_process(resume_physics)
	key = ""
	actual_vents = false
	transition_alpha = 0.0
	_motion = Motion.NONE
	_hinge = {}
	_level_locker = false
	actor = null
	_world = null


func _set_swing(progress: float) -> void:
	if _hinge.is_empty() or not is_instance_valid(_world):
		return
	var assets: Variant = _world.get("assets")
	if assets != null and assets.has_method("set_locker_swing"):
		assets.set_locker_swing(int(_hinge.tag),_vec(_hinge.pivot),float(_hinge.angle)*progress)


static func _ease(p: float, start: float, finish: float) -> float:
	return smoothstep(start,finish,p)


static func _vec(value: Array) -> Vector3:
	return Vector3(value[0],value[1],value[2])
