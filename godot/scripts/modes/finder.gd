extends Node3D
## Game-only viewfinder. No device camera, microphone, desktop or file access.
## One 480×240 viewport; the phone and screen are excluded from its cull mask.
const PHONE_LAYER := 1 << 17
const REPLAY_LAYER := 1 << 18
const ACTOR := preload("res://scenes/actors/Student.tscn")
const WITNESS := preload("res://scenes/actors/UnknownStudent.tscn")
var view := SubViewport.new()
var lens := Camera3D.new()
var phone := Node3D.new()
var screen := Node3D.new()
var button: MeshInstance3D
var cinema: Camera3D
var copy := TextureRect.new()
var world: Node3D
var elapsed := 0.0
var figures: Dictionary = {}
var last_doors := -1
var replay_anchor := Vector3.INF

func _mesh(parent: Node3D, mesh: PrimitiveMesh, color: Color, local: Vector3, display := false) -> MeshInstance3D:
	var part := MeshInstance3D.new()
	var paint := StandardMaterial3D.new()
	paint.albedo_color = color
	if display:
		paint.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		paint.albedo_texture = view.get_texture()
	else:
		paint.metallic = 0.42
		paint.roughness = 0.32
	part.mesh = mesh
	part.material_override = paint
	part.layers = PHONE_LAYER
	part.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	part.position = local
	parent.add_child(part)
	return part

func _box(parent: Node3D, size: Vector3, color: Color, at := Vector3.ZERO) -> MeshInstance3D:
	var box := BoxMesh.new()
	box.size = size
	return _mesh(parent,box,color,at)

func _panel(parent: Node3D, size: Vector2, z: float) -> void:
	var panel := QuadMesh.new()
	panel.size = size
	_mesh(parent,panel,Color.WHITE,Vector3.BACK*z,true)

func setup(level: Node3D, layer: CanvasLayer) -> void:
	world = level
	view.size = Vector2i(480,240)
	view.render_target_update_mode = SubViewport.UPDATE_DISABLED
	view.gui_disable_input = true
	view.world_3d = get_world_3d()
	add_child(view)
	view.add_child(lens)
	lens.fov = 60.0
	lens.cull_mask = 1 | REPLAY_LAYER
	lens.make_current()
	add_child(phone)
	_box(phone,Vector3(0.166,0.083,0.009),Color("343b42"))
	_box(phone,Vector3(0.164,0.081,0.0094),Color("121519"))
	_box(phone,Vector3(0.021,0.002,0.003),Color("8a9094"),Vector3(0.042,0.042,0))
	_box(phone,Vector3(0.028,0.026,0.003),Color("252a35"),Vector3(-0.062,0.021,-0.0055))
	for x in [-0.068, -0.056]:
		var glass := CylinderMesh.new()
		glass.top_radius = 0.005
		glass.bottom_radius = 0.005
		glass.height = 0.002
		glass.radial_segments = 12
		_mesh(phone,glass,Color("122937"),Vector3(x,0.021,-0.008)).rotation.x = PI/2
	button = _box(phone,Vector3(0.003,0.003,0.001),Color("ef3c28"),Vector3(-0.080,0.026,0.005))
	_panel(phone,Vector2(0.154,0.077),0.0049)
	phone.hide()
	add_child(screen)
	_box(screen,Vector3(1.68,0.945,0.025),Color("161c20"))
	_panel(screen,Vector2(1.65,0.825),0.013)
	screen.hide()
	layer.add_child(copy)
	copy.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	copy.mouse_filter = Control.MOUSE_FILTER_IGNORE
	copy.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	copy.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	copy.texture = view.get_texture()
	copy.hide()

func _render(dt: float, fps: float) -> void:
	elapsed += dt
	if elapsed >= 1.0/fps:
		elapsed = fmod(elapsed, 1.0/fps)
		view.render_target_update_mode = SubViewport.UPDATE_ONCE

func live(eyes: Camera3D, raised: bool, recording: bool, dt: float) -> void:
	phone.show()
	button.visible = recording
	var at := Vector3(0,-0.018,-0.19) if raised else Vector3(0.144,-0.120,-0.255)
	phone.global_transform = eyes.global_transform.translated_local(at)
	if not raised:
		phone.rotate_object_local(Vector3.UP,-0.24)
		phone.rotate_object_local(Vector3.RIGHT,-0.21)
	lens.global_transform = eyes.global_transform
	_render(dt,15.0 if raised else 9.0)

func remote(pose: Array, pitch: float, raised: bool) -> void:
	phone.show()
	button.hide()
	var basis3 := Basis.from_euler(Vector3(pitch,pose[3],0))
	var hold := Vector3(0.12,1.48,-0.36) if raised else Vector3(0.20,1.10,-0.34)
	phone.global_transform = Transform3D(basis3,Vector3(pose[0],pose[1],pose[2]) + Basis(Vector3.UP,pose[3])*hold)

func seat(here: Vector3, board: Vector3, direction: Vector3) -> void:
	phone.hide()
	if not here.is_finite() or not board.is_finite():
		copy.show()
		return
	cinema = Camera3D.new()
	add_child(cinema)
	cinema.cull_mask = 1 | PHONE_LAYER
	cinema.global_position = here + Vector3.UP*0.76
	cinema.look_at(board)
	cinema.fov = 40
	cinema.make_current()
	screen.global_position = board + direction * 0.045
	screen.look_at(screen.global_position - direction)
	screen.show()
	if world.has_method("track_actor"):
		world.call("track_actor",here)

func _figure(key: String, witness := false) -> Node3D:
	if not figures.has(key):
		var actor: Node3D = (WITNESS if witness else ACTOR).instantiate()
		add_child(actor)
		for mesh in actor.find_children("*","MeshInstance3D",true,false):
			mesh.layers = REPLAY_LAYER
		figures[key] = actor
	var node: Node3D = figures[key]
	node.show()
	return node

func _pose(row: Array, next: Array, blend: float, duration: float, dt: float) -> void:
	var node := _figure(row[0])
	var point: Array = row[1]
	var later: Array = next[1]
	var a := Vector3(point[0],point[1],point[2])
	var b := Vector3(later[0],later[1],later[2])
	var flags := 0
	if row.size() > 2:
		a.y = row[2][0]
		b.y = next[2][0] if next.size() > 2 else a.y
		flags = int(row[2][1])
	else:
		a.y -= 1.62
		b.y -= 1.62
	node.global_position = a.lerp(b,blend)
	node.rotation.y = lerp_angle(point[3],later[3],blend)
	node.set("airborne",bool(flags&2))
	node.set("crouched",bool(flags&1))
	node.call("animate", minf(7.0,a.distance_to(b)*1000.0/maxf(1.0,duration)),dt)

func _doors(clip: Dictionary, time: int) -> void:
	if not world.has_method("apply_doors") or not clip.has("doorTrack"):
		return
	var open := {}
	var stamp := -1
	for event: Dictionary in clip.doorTrack:
		if int(event.at) > time:
			break
		if not event.get("delta") is Array:
			return
		stamp = int(event.at) + 25000*int(clip.id)
		for item: Array in event.delta:
			if int(item[1]) == 0:
				open.erase(item[0])
			else:
				open[item[0]] = item
	if stamp != last_doors:
		# Review only: live player input and motion are disabled by the room.
		# Never emit door commands for this historical pose.
		world.call("apply_doors",open.values(),true)
		last_doors = stamp

func play(clip: Dictionary, time: int, dt: float) -> void:
	var frames: Array = clip.frames
	var i := 0
	while i+1 < frames.size() and frames[i+1].at <= time:
		i += 1
	var prev: Dictionary = frames[i]
	var after: Dictionary = frames[mini(i+1,frames.size()-1)]
	var gap := float(after.at - prev.at)
	var t := clampf((time - prev.at)/maxf(1.0,gap),0.0,1.0)
	var a: Array = prev.camera
	var b: Array = after.camera
	lens.global_position = Vector3(a[0],a[1],a[2]).lerp(Vector3(b[0],b[1],b[2]),t)
	replay_anchor = lens.global_position
	lens.global_rotation = Vector3(lerpf(a[4],b[4],t),lerp_angle(a[3],b[3],t),0)
	for fig: Node3D in figures.values():
		fig.hide()
	for row: Array in prev.actors:
		var other := row
		for peer: Array in after.actors:
			if peer[0] == row[0]:
				other = peer
				break
		_pose(row, other, t, gap, dt)
	for ev: Dictionary in clip.events:
		var age := time - int(ev.at)
		if age < 0:
			continue
		if ev.has("witness") and age < int(ev.get("held",0) if ev.get("cut",false) else 1800):
			var ghost := _figure("@witness",true)
			ghost.global_position = Vector3(ev.witness[0],ev.witness[1],ev.witness[2])
			# The server records +Z as forward; this imported model faces -Z.
			ghost.rotation.y = ev.witness[3] + PI
		if ev.has("animation") and age < 1250 and figures.has(ev.animation.id):
			var action: String = ev.animation.emote
			figures[ev.animation.id].gesture(action if action in ["wave","clap"] else "dance_a",0.1)
	_doors(clip,time)
	_render(dt,20.0)
