extends Node3D
## Read the authored gym hoops from the exact current school model.
## Coordinates are the centers of the two high, isolated court_white
## components in that GLB (outer width .453125 m, top 3.05176 m).
## This mode creates no rim/goal proxy: original world collision owns rebounds.
signal scored
signal drill_changed
const MODEL := "dd9b24c8d628e0aac8775b1f3d6ed13881e957d46869c39babedc2abccd8f5da"
const RECORD := "user://nis-basketball-v1.cfg"
const TARGET_RADIUS := .103
const BALL_RADIUS := .12
const RIM_RADIUS := .225
const GYM_RINGS := [Vector3(4.16015625,3.05,82.796875),Vector3(31.240234375,3.05,82.796875)]

var rims: Array[Vector3] = []
var rim := Vector3.INF
var best := 0
var baskets := 0
var drill_hits := 0
var drill_elapsed := 0.0
var drill_best_ms := 0
var drill_phase := "idle"
var _path := RECORD
var _shot: RigidBody3D
var _prior := Vector3.INF
var _flight := 0.0

func configure_storage(path: String) -> void:
	_path = path

func _ready() -> void:
	var config := ConfigFile.new()
	if not _path.is_empty() and config.load(_path) == OK:
		best = _read_int(config,"baskets",999)
		drill_best_ms = _read_int(config,"drill_ms",59999)

static func _read_int(config: ConfigFile, key: String, cap: int) -> int:
	var value: Variant = config.get_value("court",key,0)
	return int(value) if value is int and value > 0 and value <= cap else 0

func _save() -> void:
	if _path.is_empty(): return
	var config := ConfigFile.new()
	config.load(_path)
	config.set_value("court","baskets",maxi(best,_read_int(config,"baskets",999)))
	var time := _read_int(config,"drill_ms",59999)
	if drill_best_ms > 0:
		config.set_value("court","drill_ms",mini(time,drill_best_ms) if time > 0 else drill_best_ms)
	config.save(_path)

static func _trace(space: PhysicsDirectSpaceState3D, from: Vector3, to: Vector3) -> Dictionary:
	var query := PhysicsRayQueryParameters3D.create(from,to,1)
	query.hit_from_inside = true
	return space.intersect_ray(query)

func install(school_model: String) -> bool:
	if not rims.is_empty(): return true
	if school_model != MODEL: return false
	var space := get_world_3d().direct_space_state
	for candidate: Vector3 in GYM_RINGS:
		# Empty central aperture and solid points around the top prove the
		# packed world's net/rim still matches the approved GLB.
		if not _trace(space,candidate+Vector3.UP*.10,candidate-Vector3.UP*.055).is_empty(): continue
		var quadrants := 0
		var solid_edges := 0
		for i in 24:
			var angle := TAU*float(i)/24.0
			var radial := Vector3(cos(angle),0,sin(angle))
			# The existing net lip is a thin triangulated surface, not a
			# continuous cylinder. Sample its measured collar, not one radius.
			for offset: float in [-.012,-.007,-.002,.002,.006]:
				var edge := candidate + radial * (RIM_RADIUS+offset)
				var hit := _trace(space,edge+Vector3.UP*.10,edge-Vector3.UP*.060)
				if not hit.is_empty() and absf(hit.position.y-candidate.y) < .05:
					quadrants |= 1 << (i / 6)
					solid_edges += 1
					break
		# The exact packed gym has 12 west and 10 east samples at this
		# resolution. Both still have an empty center and all four edges.
		if quadrants == 15 and solid_edges >= 10: rims.append(candidate)
	if not rims.is_empty(): rim = rims[0]
	return not rims.is_empty()

func nearest(origin: Vector3) -> Vector3:
	var result := Vector3.INF
	var distance := 12.0 ** 2
	for candidate: Vector3 in rims:
		if absf(candidate.y-origin.y) > 2.35: continue
		var d := candidate.distance_squared_to(origin)
		if d < distance:
			result = candidate
			distance = d
	return result

static func shot_velocity(look: Vector3, power := .96) -> Vector3:
	# Same input-only loft curve as court-shot.js, no rim or score input.
	var p := clampf(power,0.0,1.0) - .6
	var flat := Vector3(look.x,0.0,look.z)
	if flat.length_squared() < .000001: return Vector3.ZERO
	var pitch := atan2(look.y,flat.length())
	var lift := clampf((pitch + .65)/.7,0.0,1.0)
	var theta := minf(1.49,pitch+.72*lift)
	var speed := 6.35+3.4*p+9.0*p*p*p
	return flat.normalized()*speed*cos(theta)+Vector3.UP*speed*sin(theta)

static func crossed(previous: Vector3, current: Vector3, ring: Vector3) -> bool:
	if not previous.is_finite() or not current.is_finite() or not ring.is_finite(): return false
	if previous.y <= ring.y or current.y > ring.y: return false
	var at := previous.lerp(current,(previous.y-ring.y)/(previous.y-current.y))
	return Vector2(at.x-ring.x,at.z-ring.z).length_squared() < TARGET_RADIUS ** 2

func toggle_drill() -> void:
	if drill_phase in ["ready","running"]:
		drill_phase = "idle"
	else:
		drill_phase = "ready"
	drill_hits = 0
	drill_elapsed = 0.0
	drill_changed.emit()

func track(ball: RigidBody3D) -> void:
	if not is_instance_valid(ball) or ball.get_meta("school_item","") != "basketball": return
	var target := nearest(ball.global_position)
	if not target.is_finite(): return
	rim = target
	_shot = ball
	_prior = ball.global_position
	_flight = 0.0
	if drill_phase == "ready":
		drill_phase = "running"
		drill_changed.emit()

func tick(dt: float) -> void:
	if drill_phase == "running":
		var prior_seconds := ceili(60.0-drill_elapsed)
		drill_elapsed = minf(60.0,drill_elapsed+dt)
		if drill_elapsed >= 60.0: drill_phase = "expired"
		if ceili(60.0-drill_elapsed) != prior_seconds: drill_changed.emit()
	if not is_instance_valid(_shot) or _shot.is_queued_for_deletion(): return
	_flight += dt
	var at := _shot.global_position
	if _flight > 7.0 or at.distance_squared_to(_prior) > 1.0:
		_shot = null
		return
	if crossed(_prior,at,rim):
		_shot = null # A rebounding same shot can never add a second point.
		baskets = mini(999,baskets+1)
		if baskets > best:
			best = baskets
			_save()
		if drill_phase == "running":
			drill_hits += 1
			if drill_hits >= 3:
				drill_phase = "completed"
				var elapsed := clampi(roundi(drill_elapsed*1000.0),1,59999)
				if drill_best_ms == 0 or elapsed < drill_best_ms:
					drill_best_ms = elapsed
					_save()
		scored.emit()
	_prior = at
