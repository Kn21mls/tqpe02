extends StaticBody3D
## Free fixture, derived from the real start and local floor, as in Three.js.
## Only a released body physically entering the opening can score.
signal scored(count: int, best: int)
const MODEL := "dd9b24c8d628e0aac8775b1f3d6ed13881e957d46869c39babedc2abccd8f5da"
const SAVE := "user://nis-free-bin-v1.cfg"
const MOUTH := .46
const MIN_ENTRY := .125
const RETAIN_RADIUS := .13
var count := 0
var best := 0
var _path := SAVE
var _throws: Array[Dictionary] = []

func configure_storage(path: String) -> void:
	_path = path
	var cfg := ConfigFile.new()
	if not _path.is_empty() and cfg.load(_path) == OK: best = _read_best(cfg)

static func _read_best(cfg: ConfigFile) -> int:
	var value: Variant = cfg.get_value("free", "bin", 0)
	return value if value is int and value >= 0 and value <= 999999 else 0

static func _ray(space: PhysicsDirectSpaceState3D, from: Vector3, to: Vector3) -> Dictionary:
	var q := PhysicsRayQueryParameters3D.create(from,to,1)
	q.hit_from_inside = true
	return space.intersect_ray(q)

static func locate(space: PhysicsDirectSpaceState3D, eye: Vector3, view: Vector3) -> Vector3:
	var floor_ := _ray(space,eye,eye + Vector3.DOWN * 2.5)
	var forward := Vector3(view.x,0.0,view.z).normalized()
	if floor_.is_empty() or forward.is_zero_approx(): return Vector3.INF
	for angle: float in [.8,-.8,1.4,-1.4,2.0,-2.0,.4,-.4]:
		var heading := forward.rotated(Vector3.UP,angle)
		if not _ray(space,eye,eye+heading*3.4).is_empty(): continue
		var at := eye + heading * 2.8
		var hit := _ray(space,at,at + Vector3.DOWN * 2.5)
		if hit.is_empty() or absf(hit.position.y-floor_.position.y) > .15 or hit.normal.y < .85: continue
		var origin: Vector3 = hit.position
		var radius := CylinderShape3D.new()
		radius.radius = .215
		radius.height = .51
		var q := PhysicsShapeQueryParameters3D.new()
		q.shape = radius
		q.collision_mask = 1
		q.transform = Transform3D(Basis.IDENTITY,origin+Vector3.UP*.275)
		if space.intersect_shape(q,1).is_empty(): return origin
	return Vector3.INF

func install(at: Vector3) -> void:
	if not at.is_finite(): return
	global_position = at
	collision_layer = 1
	collision_mask = 0
	var metal := StandardMaterial3D.new()
	metal.albedo_color = Color("8b98a3")
	metal.roughness = .55
	metal.cull_mode = BaseMaterial3D.CULL_DISABLED
	var shell := CylinderMesh.new()
	shell.top_radius = .19
	shell.bottom_radius = .15
	shell.height = MOUTH
	shell.radial_segments = 20
	shell.rings = 0
	shell.cap_top = false
	shell.cap_bottom = false
	var open_shell := MeshInstance3D.new()
	open_shell.mesh = shell
	open_shell.material_override = metal
	open_shell.position.y = MOUTH * .5
	add_child(open_shell)
	var base := CylinderMesh.new()
	base.top_radius = .148
	base.bottom_radius = .148
	base.height = .02
	base.radial_segments = 20
	base.rings = 0
	var base_view := MeshInstance3D.new()
	base_view.mesh = base
	base_view.material_override = metal
	base_view.position.y = .01
	add_child(base_view)
	var foot := CylinderShape3D.new()
	foot.height = .02
	foot.radius = .15
	_shape(foot,Vector3.UP*.01)
	var wall := BoxShape3D.new()
	wall.size = Vector3(.120,MOUTH,.024)
	for i in 10:
		var angle := TAU * i / 10.0
		_shape(wall,Vector3(cos(angle)*.17,MOUTH*.5,sin(angle)*.17),PI*.5-angle)
	configure_storage(_path)

func _shape(kind: Shape3D, at: Vector3, turn := 0.0) -> void:
	var collision := CollisionShape3D.new()
	collision.shape = kind
	collision.position = at
	collision.rotation.y = turn
	add_child(collision)

static func entered(before: Vector3, at: Vector3) -> bool:
	if before.y <= MOUTH or at.y > MOUTH: return false
	var aperture := before.lerp(at,(before.y-MOUTH)/(before.y-at.y))
	return Vector2(aperture.x,aperture.z).length_squared() < MIN_ENTRY ** 2

func track(item: RigidBody3D) -> void:
	# Weak references cannot keep an expired or collected physics body alive.
	_throws.append({"body":weakref(item),"prior":item.global_position-global_position,"entered":false})

func _physics_process(_dt: float) -> void:
	for i in range(_throws.size()-1,-1,-1):
		var shot := _throws[i]
		var item := (shot.body as WeakRef).get_ref() as RigidBody3D
		if not is_instance_valid(item) or item.is_queued_for_deletion():
			_throws.remove_at(i)
			continue
		var at := item.global_position-global_position
		shot.entered = (shot.entered and at.y < MOUTH+.10) or entered(shot.prior,at)
		shot.prior = at
		if not shot.entered or at.y < .045 or at.y > .35 or item.linear_velocity.y >= .2 \
				or Vector2(at.x,at.z).length_squared() >= RETAIN_RADIUS ** 2: continue
		_throws.remove_at(i)
		count = mini(999999,count+1)
		if count > best:
			best = count
			_save()
		scored.emit(count,best)

func _save() -> void:
	if _path.is_empty(): return
	var cfg := ConfigFile.new()
	cfg.load(_path)
	cfg.set_value("free","bin",maxi(best,_read_best(cfg)))
	cfg.save(_path)
