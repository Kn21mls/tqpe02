extends Node3D
## Optional Free Play cue. Only sample already resident floor and an actually
## occulted retreat. If there is no good candidate, nothing happens.
const AIR := preload("res://assets/generated/after-hours-air-109c39ab.mp3")
const Witness := preload("res://scenes/actors/UnknownStudent.tscn")
const CHEST := Vector3.UP * 1.18
const FACE := Vector3.UP * 1.54
const REGULAR_GAP := 82.0
var camera: Camera3D
var rng := RandomNumberGenerator.new()
var level := 1
var quiet := false
var _actor: Node3D
var _air: AudioStreamPlayer3D
var _age := 0.0
var _next := 0.0
var _route_begin := Vector3.ZERO
var _route_end := Vector3.ZERO
var _fade_move := 0.0
var _watch := 0.0
var _seen := PackedVector3Array()
var _watch_position := Vector3.INF
var _last_idle := 0.0

func configure(eyes: Camera3D, seed_value: int) -> void:
	camera = eyes
	rng.seed = seed_value
	_next = rng.randf_range(90.0,180.0)
	_air = AudioStreamPlayer3D.new()
	_air.playback_type = AudioServer.PLAYBACK_TYPE_STREAM
	if AudioServer.get_bus_index(&"SchoolAmbience") >= 0:
		_air.bus = &"SchoolAmbience"
	_air.stream = AIR
	_air.volume_db = -23.0
	_air.max_distance = 15.0
	_air.unit_size = 3.4
	add_child(_air)

func _physics_process(dt: float) -> void:
	if not is_instance_valid(camera): return
	if level == 0:
		if _air.playing: _air.stop()
		_clear()
		return
	if _actor != null:
		_update_actor(dt)
		return
	if quiet: return
	_age += dt
	var moved := camera.global_position.distance_squared_to(_watch_position) > 0.035 if _watch_position.is_finite() else true
	_last_idle = 0.0 if moved else _last_idle+dt
	if moved: _watch_position = camera.global_position
	if _age < _next or _last_idle < 0.6: return
	_next = _age + rng.randf_range(10.0,24.0)
	if level==1 and rng.randf()<0.7: return
	if rng.randf() < 0.22:
		_try_air()
	else:
		_try_cue()

func _try_air() -> void:
	if _air.playing: return
	var side := camera.global_basis.x * (-1.0 if rng.randf()<0.5 else 1.0)
	var target := _floor(camera.global_position + side*4.0 - camera.global_basis.z*2.0)
	if not target.is_finite(): return
	_air.global_position = target + Vector3.UP * 2.15
	_air.play()
	_next = maxf(_next,_age+45.0)

func _try_cue() -> void:
	var f := -camera.global_basis.z
	f.y = 0
	if f.length_squared()<0.2: return
	f = f.normalized()
	var right := f.cross(Vector3.UP)
	for trial in 9:
		var side := -1.0 if rng.randf()<0.5 else 1.0
		var dist := rng.randf_range(4.5,8.5)
		var width := rng.randf_range(0.41,0.71)
		var anchor := camera.global_position + f*dist + right * (dist*width*side)
		var start := _floor(anchor)
		if not start.is_finite() or _occluded(start+FACE): continue
		if _repeated(start): continue
		for drift in [side,-side]:
			var stop := _floor(anchor + right * (drift * 1.25) + f * 0.18)
			if not stop.is_finite() or absf(stop.y-start.y)>0.05 or not _occluded(stop+FACE) or not _occluded(stop+CHEST): continue
			if not _ray(start+CHEST,stop+CHEST).is_empty() or not _ray(start+Vector3.UP*0.33,stop+Vector3.UP*0.33).is_empty(): continue
			_enter(start,stop)
			return

func _floor(point: Vector3) -> Vector3:
	var eye_y := camera.global_position.y
	var top := Vector3(point.x,eye_y+0.06,point.z)
	var hit := _ray(top,top-Vector3.UP*2.24)
	if hit.is_empty() or (hit.normal as Vector3).y<0.83: return Vector3.INF
	var floor_point: Vector3 = hit.position
	if absf(floor_point.y-(eye_y-1.62))>0.24 or not _ray(floor_point+Vector3.UP*0.04,floor_point+Vector3.UP*1.72).is_empty():
		return Vector3.INF
	return floor_point

func _ray(from: Vector3, to: Vector3) -> Dictionary:
	return get_world_3d().direct_space_state.intersect_ray(PhysicsRayQueryParameters3D.create(from,to,1|4))

func _occluded(target: Vector3) -> bool:
	return not _ray(camera.global_position,target).is_empty()

func _repeated(start: Vector3) -> bool:
	for point in _seen:
		if point.distance_squared_to(start)<16.0: return true
	return false

func _enter(start: Vector3, stop: Vector3) -> void:
	_actor = Witness.instantiate() as Node3D
	add_child(_actor)
	_actor.global_position = start
	_actor.look_at(Vector3(camera.global_position.x,start.y,camera.global_position.z))
	_route_begin = start
	_route_end = stop
	_fade_move = 0.0
	_watch = rng.randf_range(0.24,0.55)
	_seen.append(start)
	if _seen.size()>5: _seen.remove_at(0)
	_next = _age + rng.randf_range(REGULAR_GAP,REGULAR_GAP+96.0)

func _update_actor(dt: float) -> void:
	if not is_instance_valid(_actor): return
	_watch -= dt
	if _watch > 0.0: return
	_fade_move = minf(1.0,_fade_move+dt*1.26)
	var next := _route_begin.lerp(_route_end,smoothstep(0.0,1.0,_fade_move))
	var direction := next-_actor.global_position
	if direction.length_squared()>0.0000002:
		var desired := atan2(-direction.x,-direction.z)
		_actor.rotation.y = lerp_angle(_actor.rotation.y,desired,minf(1.0,dt*7.0))
		_actor.animate(clampf(direction.length()/maxf(dt,0.001),0.17,2.8),dt)
	_actor.global_position = next
	if _fade_move == 1.0:
		_actor.animate(0.0,dt)
		# Never disappear where the player can see the witness.
		if camera.is_position_behind(next+CHEST) or (_occluded(next+FACE) and _occluded(next+CHEST)):
			_clear()

func _clear() -> void:
	if is_instance_valid(_actor):
		_actor.hide()
		_actor.queue_free()
	_actor = null

func pause_audio(paused: bool) -> void:
	if is_instance_valid(_air): _air.stream_paused = paused
