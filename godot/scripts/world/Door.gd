extends AnimatableBody3D
## The same signed angle drives the imported leaf, its hardware and its physics box.

signal moved(key: String, opened: bool, at: Vector3)
signal blocked(key: String)

const Assets := preload("res://scripts/world/SchoolAssets.gd")
const QUARTER := PI * 0.5
const RATE := QUARTER / 0.55
var key: String
var pair: String
var independent := false
var closed: Transform3D
var angle := 0.0
var target := 0.0
var _sweep := PhysicsShapeQueryParameters3D.new()
var _sweep_offset: Transform3D
var _reach: float
var _authoritative := false
var _from := 0.0
var _progress := 0.0
var _announced := false


func configure(row: Dictionary) -> void:
	key = row.key
	pair = row.get("pair", "")
	independent = row.get("independent", false)
	closed = Assets.matrix(row.matrix)
	angle = clampf(row.get("initialAngle", 0.0), -QUARTER, QUARTER)
	target = angle
	transform = closed * Transform3D(Basis(Vector3.UP, angle), Vector3.ZERO)
	var lower := Assets.vector(row.min)
	var upper := Assets.vector(row.max)
	var box := BoxShape3D.new()
	box.size = upper - lower
	_reach = upper.x
	$Panel.shape = box
	$Panel.position = (upper + lower) * 0.5
	_sweep.shape = box
	_sweep.collision_mask = 2 | 4
	_sweep.margin = 0.001
	_sweep_offset = $Panel.transform
	set_physics_process(false)


func side_from(origin: Vector3) -> int:
	return -1 if (closed.affine_inverse() * origin).z < 0.0 else 1


func is_open() -> bool:
	return absf(target) > 0.16


func set_side(side: int, immediate := false, authoritative := false) -> void:
	var desired := clampi(side, -1, 1) * QUARTER
	if immediate:
		angle = desired
		target = desired
		transform = closed * Transform3D(Basis(Vector3.UP, angle), Vector3.ZERO)
		reset_physics_interpolation()
		set_physics_process(false)
		return
	if is_equal_approx(target, desired):
		return
	_from = angle
	_progress = 0.0
	_announced = false
	target = desired
	_authoritative = authoritative
	set_physics_process(true)


func _physics_process(delta: float) -> void:
	_progress = minf(1.0, _progress + delta * RATE / maxf(absf(target - _from), 0.15))
	var next := lerpf(_from, target, smoothstep(0, 1, _progress))
	var start := angle
	var steps := maxi(1, ceili(_reach * absf(next - start) / 0.035))
	for step in range(1, steps + 1):
		var sample := lerpf(start, next, float(step) / steps)
		var pose := closed * Transform3D(Basis(Vector3.UP, sample), Vector3.ZERO)
		_sweep.transform = pose * _sweep_offset
		if not _authoritative and not get_world_3d().direct_space_state.intersect_shape(_sweep, 1).is_empty():
			if is_zero_approx(target):
				set_side(-1 if _from < 0.0 else 1)
			else:
				target = angle
				set_physics_process(false)
			blocked.emit(key)
			return
		transform = pose
		angle = sample
	if not _announced and not is_equal_approx(start, angle):
		_announced = true
		moved.emit(key, is_open(), global_position + Vector3.UP)
	if _progress >= 1.0:
		set_physics_process(false)
