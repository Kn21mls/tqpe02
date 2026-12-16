extends SceneTree
const Scene := preload("res://scenes/actors/Player.tscn")
const Student := preload("res://scenes/actors/Student.tscn")
const Player := preload("res://scripts/actors/player.gd")
const Rig := preload("res://scripts/actors/rig.gd")
func _initialize() -> void:
	_test.call_deferred()

func _test() -> void:
	root.size = Vector2i(1280,720)
	var a := Scene.instantiate() as Player
	root.add_child(a)
	a.set_physics_process(false)
	a.set_process(false)
	a.enabled = true
	var total := -0.23
	a.look(Vector2(100,0))
	var ok: bool = a.rotation.y < -0.12 and a.rotation.y > total
	for i in 25: a._process(1.0/60.0)
	ok = ok and absf(a.rotation.y-total)<0.001
	a.spawn(Vector3.ZERO,0.0)
	a.look(Vector2(600,0))
	for i in 25: a._process(1.0/60.0)
	var flick: float = a.rotation.y
	a.spawn(Vector3.ZERO,0.0)
	for i in 6: a.look(Vector2(100,0))
	for i in 25: a._process(1.0/60.0)
	ok = ok and absf(flick+1.38)<0.001 and is_equal_approx(flick,a.rotation.y)
	a.rotation.y = 0.0
	a.reduced = true
	a.look(Vector2(100,0))
	ok = ok and absf(a.rotation.y-total)<0.001
	a.spawn(Vector3.ZERO,0.0)
	a.reduced = false
	a.look(Vector2(100,0))
	var after: float = a.rotation.y
	a.enabled = false
	a._process(0.1)
	ok = ok and is_equal_approx(after,a.rotation.y) and a.eyes.rotation.z==0.0
	a.enabled = true
	a.look(Vector2(100,30))
	var wheel_pose := a.eyes.global_transform
	a.look_blocked = true
	a.look(Vector2(300,100))
	a._process(0.1)
	ok = ok and a.eyes.global_transform.is_equal_approx(wheel_pose)
	a.look_blocked = false
	a.look(Vector2(100,0))
	ok = ok and not a.eyes.global_transform.is_equal_approx(wheel_pose)
	var view_ok := _check_view_body(a)
	print("CAMERA_RESPONSE " + ("PASS" if ok and view_ok else "FAIL"))
	quit(0 if ok and view_ok else 1)


func _check_view_body(a: Player) -> bool:
	a.spawn(Vector3.ZERO,0.0,-1.48)
	var other := Student.instantiate() as Rig
	root.add_child(other)
	var mesh := a.body.find_children("*","MeshInstance3D",true,false)[0] as MeshInstance3D
	var peer := other.find_children("*","MeshInstance3D",true,false)[0] as MeshInstance3D
	if mesh.layers != Rig.VIEW_BODY_LAYER or a.eyes.cull_mask & mesh.layers == 0 \
			or peer.layers != 1 or peer.mesh.get_surface_count() != 10:
		printerr("Local and peer meshes must use independent layers and surfaces.")
		return false
	if mesh.mesh.get_surface_count() != 2 or mesh.skin == null or peer.skin == null:
		printerr("Local mesh must retain the two skinned lower-body surfaces.")
		return false
	for i in mesh.mesh.get_surface_count():
		var name_ := StringName(mesh.mesh.surface_get_name(i))
		if not name_ in Rig.VIEW_SURFACES: return false
		var peer_index := (peer.mesh as ArrayMesh).surface_find_by_name(name_)
		if peer_index < 0 or peer.mesh.surface_get_material(peer_index) != mesh.mesh.surface_get_material(i):
			return false
		var view_arrays: Array = mesh.mesh.surface_get_arrays(i)
		var peer_arrays: Array = peer.mesh.surface_get_arrays(peer_index)
		if name_ == &"trousers" and view_arrays[Mesh.ARRAY_INDEX].size() >= peer_arrays[Mesh.ARRAY_INDEX].size():
			printerr("First-person trousers still contain the detached pelvis shell.")
			return false
		if name_ == &"shoes" and view_arrays[Mesh.ARRAY_VERTEX] != peer_arrays[Mesh.ARRAY_VERTEX]:
			printerr("The first-person fit changed the authored shoes.")
			return false

	var clips: AnimationPlayer = a.body.clips
	clips.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
	var closest_gap := INF
	for motion in ["idle","walk","run","crouch_idle","crouch_walk","jump","land"]:
		var low: bool = motion.begins_with("crouch")
		a._height = Player.CROUCHED_EYE if low else Player.STANDING_EYE
		a.eyes.position.y = a._height
		a._place_view_body()
		clips.play(motion)
		for sample in [0.12,0.37,0.65,0.88]:
			clips.seek(clips.get_animation(motion).length * sample,true,true)
			a.body.bones.force_update_all_bone_transforms()
			var shoes_visible := false
			var below_frame := false
			for i in mesh.mesh.get_surface_count():
				var shoe: bool = mesh.mesh.surface_get_name(i) == "shoes"
				for vertex in _skin_world_points(mesh, a.body.bones, i):
					closest_gap = minf(closest_gap, a.eyes.global_position.y - vertex.y)
					if shoe and a.eyes.is_position_in_frustum(vertex): shoes_visible = true
					if not shoe and not a.eyes.is_position_behind(vertex):
						var pixel := a.eyes.unproject_position(vertex)
						if pixel.y >= root.size.y and pixel.x > 0 and pixel.x < root.size.x:
							below_frame = true
			if motion in ["idle","crouch_idle"] and not below_frame:
				printerr("The legs read as an isolated object inside the view: ",motion)
				return false
			if not shoes_visible:
				printerr("No foot geometry in view at maximum downward pitch: ",motion)
				return false
	if closest_gap < 0.12:
		printerr("Local body crosses clearance bound: ",closest_gap)
		return false
	print("VIEW_BODY PASS local legs visible in 28 poses; remote shape intact; minimum vertical clearance ",closest_gap)
	return true


func _skin_world_points(mesh: MeshInstance3D, skeleton: Skeleton3D, surface: int) -> PackedVector3Array:
	var arrays := mesh.mesh.surface_get_arrays(surface)
	var vertices: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var joints: PackedInt32Array = arrays[Mesh.ARRAY_BONES]
	var weights: PackedFloat32Array = arrays[Mesh.ARRAY_WEIGHTS]
	var stride := floori(float(joints.size()) / vertices.size())
	var pose := PackedVector3Array()
	var used := PackedByteArray()
	used.resize(vertices.size())
	var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	for index in indices: used[index] = 1
	var binds: Array[Transform3D] = []
	for i in mesh.skin.get_bind_count():
		var bone := mesh.skin.get_bind_bone(i)
		if bone < 0: bone = skeleton.find_bone(mesh.skin.get_bind_name(i))
		binds.append(skeleton.get_bone_global_pose(bone) * mesh.skin.get_bind_pose(i))
	for v in vertices.size():
		if not used[v]: continue
		var point := Vector3.ZERO
		for i in stride:
			var j := v * stride + i
			point += (binds[joints[j]] * vertices[v]) * weights[j]
		pose.push_back(skeleton.to_global(point))
	return pose
