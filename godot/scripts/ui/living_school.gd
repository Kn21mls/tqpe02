extends Node3D
const BASE := "res://assets/generated/"
const SHADER := preload("res://shaders/living.gdshader")
@onready var shot: Camera3D = $Shot
@onready var environment_mesh: MeshInstance3D = $Set
var shots: Array
var index := -1
var elapsed := 0.0
var reduced := false
var inspecting := false
var offset := Vector2.ZERO
var weight := 0.0
var _start := Vector3.ZERO
var _end := Vector3.ZERO
var _previous_index := -1
var _previous_mesh: ArrayMesh
var _glass_shader: Shader
const YAW_TWEAK := [0.0,0.0,-0.175,0.0,0.041]
const INSPECT_RESPONSE := 7.0
const PITCH_TWEAK := [0.0,0.0,-0.012,0.0,-0.014]

func _ready() -> void:
	shots = JSON.parse_string(FileAccess.get_file_as_string(BASE+"views.json"))
	_glass_shader = Shader.new()
	_glass_shader.code = "#define GLASS\n" + SHADER.code
	visibility_changed.connect(_release_hidden_cache)
	select(0)

func _release_hidden_cache() -> void:
	if visible: return
	_previous_mesh = null
	_previous_index = -1

func select(i: int) -> void:
	if index==i or i<0 or i>=shots.size(): return
	var old_index := index
	var old_mesh := environment_mesh.mesh as ArrayMesh
	index=i
	elapsed=0.0
	weight=0.0
	offset=Vector2.ZERO
	var desc: Dictionary = shots[index]
	_start = vectors(desc.start)[0]
	_end = vectors(desc.end)[0]
	if i==_previous_index and _previous_mesh != null:
		environment_mesh.mesh = _previous_mesh
		_previous_mesh = old_mesh
		_previous_index = old_index
		_process(0.0)
		return
	var raw := FileAccess.get_file_as_bytes(BASE+"view%d.bin"%i).decompress(int(desc.bytes),FileAccess.COMPRESSION_DEFLATE)
	if raw.size()!=int(desc.bytes): return
	var n := int(desc.n)
	var data := []
	data.resize(Mesh.ARRAY_MAX)
	data[Mesh.ARRAY_VERTEX] = raw.slice(0,n*12).to_vector3_array()
	data[Mesh.ARRAY_CUSTOM0] = raw.slice(n*12,n*16)
	var mesh := ArrayMesh.new()
	for surface in 2:
		var start := 0 if surface==0 else int(desc.solid)
		var end := int(desc.solid if surface==0 else desc.count)
		if start==end: continue
		data[Mesh.ARRAY_INDEX] = raw.slice(n*16+start*4,n*16+end*4).to_int32_array()
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES,data)
		var mat := ShaderMaterial.new()
		mat.shader = SHADER
		if surface==1: mat.shader = _glass_shader
		mat.set_shader_parameter("mode",float(i))
		mat.set_shader_parameter("lamps",vectors(desc.lamps))
		mat.set_shader_parameter("tint",vectors(desc.rgb))
		mesh.surface_set_material(surface,mat)
	environment_mesh.mesh = mesh
	_previous_mesh = old_mesh
	_previous_index = old_index
	_process(0.0)

func vectors(values: Array) -> PackedVector3Array:
	var out := PackedVector3Array()
	for i in range(0,values.size(),3):
		out.append(Vector3(values[i],values[i+1],values[i+2]))
	return out

func _process(dt: float) -> void:
	if index<0 or not visible: return
	if not reduced: elapsed += dt
	var desc: Dictionary = shots[index]
	var target_weight := 1.0 if inspecting else 0.0
	# Reduced motion frames the selected view without a continuous pan,
	# animating zoom, or postponing the actual game action.
	if reduced:
		weight = target_weight
	else:
		weight = lerpf(weight,target_weight,1.0-exp(-minf(dt,0.1)*INSPECT_RESPONSE))
		if absf(weight-target_weight) < 0.004: weight = target_weight
	var k := smoothstep(0.0,1.0,weight)
	var drift := 0.0 if reduced else 1.0-k
	var yaw: float = desc.yaw+YAW_TWEAK[index]
	var pitch: float = desc.pitch+PITCH_TWEAK[index]
	var pan := sin(elapsed*0.29)*0.118*drift
	shot.position = _start.lerp(_end,k)+Vector3(cos(yaw)*pan,0.018*sin(elapsed*0.32)*drift,sin(yaw)*pan)
	shot.rotation = Vector3(lerpf(pitch,desc.povPitch+offset.y,k),-lerpf(yaw,desc.povYaw+offset.x,k)+sin(elapsed*0.28)*0.011*drift,0)
	shot.fov = lerpf(desc.fov,66.0,k)
