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
	a.spawn(Vector3.ZERO,0.0)
	a.reduced = true
	a.sensitivity = 0.5
	a.touch_sensitivity = 1.5
	a.look(Vector2(100,0))
	ok = ok and absf(a.rotation.y - total*0.5)<0.001
	a.spawn(Vector3.ZERO,0.0)
	a.look(Vector2(100,0),true)
	ok = ok and absf(a.rotation.y - total*1.5)<0.001
	a.sensitivity = 1.0
	a.touch_sensitivity = 1.0
	a.move_keys = PackedInt32Array([KEY_I,KEY_J,KEY_K,KEY_L])
	var forward := InputEventKey.new()
	forward.physical_keycode = KEY_I
	forward.keycode = KEY_I
	forward.pressed = true
	Input.parse_input_event(forward)
	Input.flush_buffered_events()
	ok = ok and a.read_move_axis() == Vector2(0,-1)
	var release := InputEventKey.new()
	release.physical_keycode = KEY_I
	release.keycode = KEY_I
	Input.parse_input_event(release)
	Input.flush_buffered_events()
	ok = ok and a.read_move_axis().is_zero_approx()
	var view_ok := _check_view_body(a)
	print("CAMERA_RESPONSE " + ("PASS" if ok and view_ok else "FAIL"))
	quit(0 if ok and view_ok else 1)


func _check_view_body(a: Player) -> bool:
	a.spawn(Vector3.ZERO,0.0,-1.43)
	var other := Student.instantiate() as Rig
	var untouched := other.find_children("*","AnimationPlayer",true,false)[0] as AnimationPlayer
	var original := untouched.get_animation_library(&"")
	root.add_child(other)
	var mesh := a.body.find_children("*","MeshInstance3D",true,false)[0] as MeshInstance3D
	var peer := other.find_children("*","MeshInstance3D",true,false)[0] as MeshInstance3D
	if mesh.layers != Rig.VIEW_BODY_LAYER or a.eyes.cull_mask & mesh.layers == 0 \
			or peer.layers != 1 or peer.mesh.get_surface_count() != 10:
		printerr("Local and peer meshes must use independent layers and surfaces.")
		return false
	if mesh.mesh.get_surface_count() != 7 or mesh.skin == null or peer.skin == null:
		printerr("Self-view should retain the full uniform and hands, omitting only the head.")
		return false
	for i in mesh.mesh.get_surface_count():
		var name_ := StringName(mesh.mesh.surface_get_name(i))
		if not name_ in Rig.VIEW_SURFACES: return false
		var peer_index := (peer.mesh as ArrayMesh).surface_find_by_name(name_)
		if peer_index < 0 or peer.mesh.surface_get_material(peer_index) != mesh.mesh.surface_get_material(i):
			return false
		var view_arrays: Array = mesh.mesh.surface_get_arrays(i)
		var peer_arrays: Array = peer.mesh.surface_get_arrays(peer_index)
		for slot in [Mesh.ARRAY_INDEX,Mesh.ARRAY_VERTEX,Mesh.ARRAY_BONES,Mesh.ARRAY_WEIGHTS]:
			if view_arrays[slot] != peer_arrays[slot]:
				printerr("Self-view altered authored geometry/skin on ",name_)
				return false

	var clips: AnimationPlayer = a.body.clips
	clips.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
	var closest := INF
	for motion in ["idle","walk","run","crouch_idle","crouch_walk","jump","land","carry","reach"]:
		var low: bool = motion.begins_with("crouch")
		var source := original.get_animation(motion)
		var local := clips.get_animation(motion)
		var remote := other.clips.get_animation(motion)
		if not _same_keys(source,remote) or not _same_keys(source,local,low):
			printerr("An original animation track or peer was altered: ",motion)
			return false
		if motion in Rig.LOOP_CLIPS and source.loop_mode != Animation.LOOP_NONE:
			printerr("Imported loop mode leaked from a playback copy: ",motion)
			return false
		if low and not local.has_meta("grounded_view"):
			printerr("Local crouch did not select the legacy grounded fit.")
			return false
		a._height = Player.CROUCHED_EYE if low else Player.STANDING_EYE
		a.eyes.position.y = a._height
		a._place_view_body()
		if not is_zero_approx(a.body.position.y) \
				or not is_equal_approx(a.body.position.z,0.415 if low else 0.235):
			printerr("Self-view moved away from the old stance/floor anchor.")
			return false
		clips.play(motion)
		for sample in [0.12,0.37,0.65,0.88]:
			clips.seek(local.length*sample,true,true)
			a.body.bones.force_update_all_bone_transforms()
			var soles := INF
			var shoes_visible := false
			var jacket_visible := false
			for i in mesh.mesh.get_surface_count():
				var name_: String = mesh.mesh.surface_get_name(i)
				for vertex in _skin_world_points(mesh,a.body.bones,i):
					if name_ == "shoes":
						soles = minf(soles,vertex.y-a.global_position.y)
					if not a.eyes.is_position_in_frustum(vertex): continue
					if name_ == "shoes": shoes_visible = true
					if name_ == "jacket": jacket_visible = true
					closest = minf(closest,vertex.distance_to(a.eyes.global_position))
			if not shoes_visible or (motion == "idle" and not jacket_visible):
				printerr("Missing first-person uniform/foot silhouette: ",motion)
				return false
			if low and absf(soles)>0.012:
				printerr("Crouch support shoe wandered off the visual floor: ",soles)
				return false
	if closest < a.eyes.near*2.0:
		printerr("A visible self-body point approaches the eye: ",closest)
		return false
	print("VIEW_BODY PASS original 7 surfaces, 10 remote, 36 authored/grounded poses, nearest visible point ",closest)
	return true


func _same_keys(source: Animation, candidate: Animation, allow_legacy_crouch := false) -> bool:
	if not is_equal_approx(source.length,candidate.length) or source.get_track_count()!=candidate.get_track_count():
		return false
	for i in source.get_track_count():
		var path := source.track_get_path(i)
		var type := source.track_get_type(i)
		if path != candidate.track_get_path(i) or type != candidate.track_get_type(i): return false
		if allow_legacy_crouch and path.get_subname_count() == 1:
			var bone := str(path.get_subname(0))
			if (bone == "hips" and type == Animation.TYPE_POSITION_3D) or \
					(type == Animation.TYPE_ROTATION_3D and bone.get_slice(".",0) in ["thigh","shin","foot"]):
				continue
		if source.track_get_key_count(i)!=candidate.track_get_key_count(i): return false
		for key in source.track_get_key_count(i):
			if source.track_get_key_time(i,key)!=candidate.track_get_key_time(i,key) \
					or source.track_get_key_value(i,key)!=candidate.track_get_key_value(i,key):
				return false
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
