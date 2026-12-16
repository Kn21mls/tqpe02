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

func _ready() -> void:
	shots = JSON.parse_string(FileAccess.get_file_as_string(BASE+"views.json"))
	select(0)

func select(i: int) -> void:
	if index==i: return
	index=i
	elapsed=0.0
	weight=0.0
	offset=Vector2.ZERO
	var desc: Dictionary = shots[index]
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
		if surface==1:
			var glass := Shader.new()
			glass.code = "#define GLASS\n" + SHADER.code
			mat.shader = glass
		mat.set_shader_parameter("mode",float(i))
		mat.set_shader_parameter("lamps",vectors(desc.lamps))
		mat.set_shader_parameter("tint",vectors(desc.rgb))
		mesh.surface_set_material(surface,mat)
	environment_mesh.mesh = mesh
	_process(0.0)

func vectors(values: Array) -> PackedVector3Array:
	var out := PackedVector3Array()
	for i in range(0,values.size(),3):
		out.append(Vector3(values[i],values[i+1],values[i+2]))
	return out

func _process(dt: float) -> void:
	if index<0 or not visible: return
	elapsed += dt
	var desc: Dictionary = shots[index]
	weight = move_toward(weight,1.0 if inspecting else 0.0,dt*(8.0 if reduced else 1.65))
	var k := smoothstep(0.0,1.0,weight)
	var drift := 0.0 if reduced else 1.0-k
	var yaw: float = desc.yaw+[0.0,0.0,-0.175,0.0,0.041][index]
	var pitch: float = desc.pitch+[0.0,0.0,-0.012,0.0,-0.014][index]
	var pan := sin(elapsed*0.29)*0.118*drift
	shot.position = vectors(desc.start)[0].lerp(vectors(desc.end)[0],k)+Vector3(cos(yaw)*pan,0.018*sin(elapsed*0.32)*drift,sin(yaw)*pan)
	shot.rotation = Vector3(lerpf(pitch,desc.povPitch+offset.y,k),-lerpf(yaw,desc.povYaw+offset.x,k)+sin(elapsed*0.28)*0.011*drift,0)
	shot.fov = lerpf(desc.fov,66.0,k)
