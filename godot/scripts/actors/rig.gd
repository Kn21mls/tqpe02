extends Node3D

# Use a dedicated visual layer for legs visible to the player's eyes. Phone
# and cinema cameras intentionally exclude it; peers use the unmodified rig.
const VIEW_BODY_LAYER := 1 << 16
const VIEW_SURFACES := [&"trousers", &"shoes"]
static var _view_meshes: Dictionary[ArrayMesh, ArrayMesh] = {}

@export var monitor := false
@export var local_body := false
@onready var bones: Skeleton3D = find_children("*", "Skeleton3D", true, false)[0]
var clips: AnimationPlayer
var phase := 0.0
var breath := 0.0
var effort := 0.0
var crouched := false
var airborne := false
var carrying := false
var override_clip := ""
var override_time := 0.0

func _ready() -> void:
	if monitor:
		return
	clips = find_children("*", "AnimationPlayer", true, false)[0]
	for key in ["idle", "walk", "run", "carry", "crouch_idle", "crouch_walk", "sit"]:
		if clips.has_animation(key):
			clips.get_animation(key).loop_mode = Animation.LOOP_LINEAR
	clips.play("idle")
	if local_body:
		_install_view_body()

func _install_view_body() -> void:
	# Shrinking the head bone leaves the neck, collar and tie on their
	# original skin binds. They can intersect the camera on a downward
	# glance or while crouching. Reuse only authored lower-body surfaces
	# in this instance instead of changing any shared rig or animation.
	for node in find_children("*", "MeshInstance3D", true, false):
		var part := node as MeshInstance3D
		var source := part.mesh as ArrayMesh
		if not source:
			part.hide()
			continue
		if not _view_meshes.has(source):
			var lower := ArrayMesh.new()
			for i in source.get_surface_count():
				var surface_name := StringName(source.surface_get_name(i))
				if not surface_name in VIEW_SURFACES: continue
				var arrays := source.surface_get_arrays(i)
				if surface_name == &"trousers": _fit_view_trousers(arrays, part.skin)
				lower.add_surface_from_arrays(source.surface_get_primitive_type(i), arrays,
					[], {}, source.surface_get_format(i) & Mesh.ARRAY_FLAG_USE_8_BONE_WEIGHTS)
				var index := lower.get_surface_count() - 1
				lower.surface_set_name(index, surface_name)
				lower.surface_set_material(index, source.surface_get_material(i))
			_view_meshes[source] = lower
		var view := _view_meshes[source]
		if view.get_surface_count() == 0:
			part.hide()
			continue
		part.mesh = view
		part.layers = VIEW_BODY_LAYER
		part.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF


func _fit_view_trousers(arrays: Array, skin: Skin) -> void:
	var hip := -1
	for i in skin.get_bind_count():
		if skin.get_bind_name(i) == &"hips" or skin.get_bind_bone(i) == bones.find_bone("hips"):
			hip = i
			break
	if hip < 0: return
	var vertices: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var normals: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	var tangents: PackedFloat32Array = arrays[Mesh.ARRAY_TANGENT]
	var bones_used: PackedInt32Array = arrays[Mesh.ARRAY_BONES]
	var weights: PackedFloat32Array = arrays[Mesh.ARRAY_WEIGHTS]
	var original: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	var stride := floori(float(bones_used.size()) / vertices.size())
	var hips_only := PackedByteArray()
	hips_only.resize(vertices.size())
	for i in vertices.size():
		var hip_weight := 0.0
		for j in stride:
			var binding := i * stride + j
			if bones_used[binding] == hip: hip_weight += weights[binding]
		hips_only[i] = 1 if hip_weight > 0.999 else 0
		if hips_only[i]: continue
		# Keep the upper edge of the first-person legs below the image, as
		# if the hips continue behind the viewer. Knees and shoes keep the
		# authored shape; only the top of each thigh curves rearward.
		const BEND := 0.121
		const HEIGHT := 0.24
		var t := clampf((vertices[i].y - 0.72) / HEIGHT, 0.0, 1.0)
		var slope := BEND * 6.0 * t * (1.0 - t) / HEIGHT
		vertices[i].z += BEND * t * t * (3.0 - 2.0 * t)
		normals[i] = Vector3(normals[i].x, normals[i].y - slope * normals[i].z, normals[i].z).normalized()
		if tangents.size() == vertices.size() * 4:
			var j := i * 4
			var tangent := Vector3(tangents[j], tangents[j+1], tangents[j+2] + slope * tangents[j+1]).normalized()
			tangents[j] = tangent.x
			tangents[j+1] = tangent.y
			tangents[j+2] = tangent.z
	# The separate opaque pelvis shell is only useful from outside.
	# Leaving its cap in place makes the feet look like props behind an oval.
	var indices := PackedInt32Array()
	for i in range(0, original.size(), 3):
		if hips_only[original[i]] and hips_only[original[i+1]] and hips_only[original[i+2]]: continue
		indices.push_back(original[i])
		indices.push_back(original[i+1])
		indices.push_back(original[i+2])
	if indices.is_empty(): return
	arrays[Mesh.ARRAY_VERTEX] = vertices
	arrays[Mesh.ARRAY_NORMAL] = normals
	arrays[Mesh.ARRAY_TANGENT] = tangents
	arrays[Mesh.ARRAY_INDEX] = indices


func gesture(clip: String, seconds: float) -> void:
	override_time = seconds
	override_clip = clip

func animate(speed: float, delta: float) -> void:
	if monitor:
		_monitor_stride(speed, delta)
		return
	override_time -= delta
	var next := "idle"
	if override_time > 0.0:
		next = override_clip
	elif airborne:
		next = "jump"
	elif crouched:
		next = "crouch_walk" if speed > 0.12 else "crouch_idle"
	elif speed > 3.1:
		next = "run"
	elif speed > 0.12:
		next = "walk"
	elif carrying:
		next = "carry"
	if not clips.has_animation(next):
		next = "walk" if speed > 0.1 else "idle"
	if clips.current_animation != next:
		clips.play(next, 0.14)
	var base := float({"walk":2.8,"run":6.66,"crouch_walk":0.9}.get(next,0.0))
	clips.speed_scale = clampf(speed/base,0.2,1.9) if base > 0 else 1.0

func _bend(joint: String, x: float, y := 0.0, z := 0.0) -> void:
	var i := bones.find_bone(joint)
	bones.set_bone_pose_rotation(i, bones.get_bone_rest(i).basis.get_rotation_quaternion() * Quaternion.from_euler(Vector3(x,y,z)))

func _monitor_stride(speed: float, dt: float) -> void:
	var running := speed > 3.1
	phase = fmod(phase + speed * dt * (8.0 if running else 6.5), TAU)
	breath += dt * (2.6 if running else 1.37)
	effort = lerpf(effort, (0.31 if running else 0.16) if speed > 0.08 else 0.0, 1.0-exp(-dt*10.0))
	var swing := sin(phase)*effort
	var trail := sin(phase-0.64)*effort
	var inhale := sin(breath)*0.015
	$Model.position.y = (absf(cos(phase))-0.5)*effort*0.068
	_bend("head", -0.075-absf(swing)*0.16-inhale*0.33,0.0,trail*0.08)
	_bend("neck",-0.035+inhale*0.46)
	_bend("chest",0.013-effort*0.28+inhale,-swing*0.31)
	for side in ["L","R"]:
		var s := 1.0 if side=="L" else -1.0
		_bend("upper_arm."+side,s*swing)
		_bend("forearm."+side,-s*trail*0.43-0.038)
		_bend("hand."+side,s*sin(phase-1.1)*effort*0.26)
		_bend("thigh."+side,-s*swing*0.86)
		_bend("shin."+side,maxf(0.0,s*swing)*0.61)
