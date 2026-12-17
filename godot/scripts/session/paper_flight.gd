extends Node3D

signal landed(distance: float)
const REACH := 0.05
var _mesh: MeshInstance3D
var _origin := Vector3.ZERO
var _velocity := Vector3.ZERO
var _elapsed := 0.0

func _ready() -> void:
	_mesh = make_visual()
	add_child(_mesh)

static func make_visual() -> MeshInstance3D:
	var paper := SurfaceTool.new()
	paper.begin(Mesh.PRIMITIVE_TRIANGLES)
	for pt: Vector3 in [
		Vector3(0,0,-.20),Vector3(-.125,.032,.12),Vector3(0,-.023,.077),
		Vector3(0,0,-.20),Vector3(0,-.023,.077),Vector3(.125,.032,.12),
		Vector3(0,0,-.20),Vector3(0,-.047,.11),Vector3(0,-.023,.077)
	]:
		paper.add_vertex(pt)
	paper.generate_normals()
	var visual := MeshInstance3D.new()
	visual.mesh = paper.commit()
	var stock := StandardMaterial3D.new()
	stock.albedo_color = Color("e3decd")
	stock.roughness = 0.96
	stock.cull_mode = BaseMaterial3D.CULL_DISABLED
	stock.emission_enabled = true
	stock.emission = Color("3c3c37")
	stock.emission_energy_multiplier = 0.4
	visual.material_override = stock
	return visual

func launch(from: Vector3, direction: Vector3) -> void:
	_origin = from
	global_position = from
	_velocity = direction.normalized()*6.5 + Vector3.UP * 0.65
	if absf(direction.y)<0.98: look_at(from+direction)

func _physics_process(dt: float) -> void:
	var here := global_position
	var heading := _velocity.normalized()
	_velocity *= maxf(0.55,1.0-(maxf(0.0,heading.y)*1.25+0.045)*dt)
	_velocity.y -= (1.9-minf(0.9,_velocity.length()/6.5*0.8))*dt
	var end := here + _velocity * dt
	var ray := PhysicsRayQueryParameters3D.create(here,end,1|4)
	var touch := get_world_3d().direct_space_state.intersect_ray(ray)
	_elapsed += dt
	if not touch.is_empty() or _elapsed > 5.0:
		if not touch.is_empty(): end = touch.position
		var distance := Vector2(end.x-_origin.x,end.z-_origin.z).length()
		landed.emit(roundf(distance*10.0)/10.0)
		queue_free()
		return
	global_position = end
	if absf(_velocity.normalized().y)<0.98: look_at(end+_velocity)
