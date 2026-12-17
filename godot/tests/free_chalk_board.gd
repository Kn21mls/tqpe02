extends SceneTree
## Uses hashed, real Solo collision tiles from the currently checked-in map.
const Assets := preload("res://scripts/world/SchoolAssets.gd")
const Chalk := preload("res://scripts/session/classroom_chalk.gd")
const Slots := preload("res://scripts/session/local_items.gd")

class ActualRoom extends Node3D:
	var assets := Assets.new()

var errors := 0

func _initialize() -> void:
	run.call_deferred()

func check(value: bool, label: String) -> void:
	if not value:
		errors += 1
		printerr("FREE_CHALK_BOARD: ", label)

func install(world: Node3D, raw: PackedByteArray) -> void:
	var shape := ConcavePolygonShape3D.new()
	shape.backface_collision = true
	shape.set_faces(raw.to_vector3_array())
	var collision := CollisionShape3D.new()
	collision.shape = shape
	var body := StaticBody3D.new()
	body.add_child(collision)
	world.add_child(body)

func run() -> void:
	var world := ActualRoom.new()
	root.add_child(world)
	if not world.assets.open(true):
		push_error("Load the existing Solo map packs before running the board test.")
		quit(1)
		return
	var installed := 0
	for tile: Dictionary in world.assets.manifest.tiles:
		if tile.collision == null or tile.id not in ["0_2","1_2","shell"]: continue
		var raw := world.assets.block(tile.collision)
		if raw.is_empty(): continue
		install(world,raw)
		installed += 1
	check(installed == 3, "three hashed surrounding collision tiles installed")

	var eye := Camera3D.new()
	world.add_child(eye)
	eye.position = Chalk.CENTER + Chalk.FRONT * 1.24
	eye.look_at(Chalk.CENTER)
	var items := Slots.new()
	world.add_child(items)
	items.configure(world,"en",eye)
	var path := "user://test-f3-drawing-%d.cfg" % OS.get_process_id()
	var board := items._chalk
	if not is_instance_valid(board):
		push_error("Current school model was not accepted by the F3 board contract.")
		quit(1)
		return
	board.configure_storage(path)
	var notices: Array[String] = []
	items.activity_notice.connect(func(message: String) -> void: notices.append(message))
	await physics_frame
	await physics_frame

	var located := false
	var physics := world.get_world_3d().direct_space_state
	for row in range(22):
		if located: break
		var distance := .33 + float(row) * .085
		for column in range(-19,20):
			var lateral := float(column) * .08
			if Vector2(distance,lateral).length_squared() > Chalk.REACH ** 2: continue
			var site := Chalk.CENTER + Chalk.FRONT * distance + Chalk.RIGHT * lateral
			var down := PhysicsRayQueryParameters3D.create(site,site - 2.2 * Vector3.UP,1)
			var ground := physics.intersect_ray(down)
			if ground.is_empty() or ground.normal.y < .8 or ground.position.y > Chalk.CENTER.y - 1.15: continue
			var query := PhysicsShapeQueryParameters3D.new()
			var capsule := CapsuleShape3D.new()
			capsule.height = 1.76
			capsule.radius = .285
			query.shape = capsule
			query.transform = Transform3D(Basis.IDENTITY, ground.position + Vector3.UP * .898)
			query.collision_mask = 1
			if not physics.intersect_shape(query,1).is_empty(): continue
			eye.position = ground.position + Vector3.UP * 1.62
			eye.look_at(Chalk.CENTER)
			if board.target(eye.position,-eye.basis.z).is_finite():
				located = true
				break
	check(located, "normal standing capsule and eye position supported by the actual school floor")
	if not located:
		quit(1)
		return
	check(board.target(eye.position,-eye.basis.z).distance_to(Vector2.ZERO) < .008,
		"the real F3 board is the first physical hit from the front")
	check(not board.target(Chalk.CENTER - Chalk.FRONT,Chalk.FRONT).is_finite(),
		"cannot draw from the back of the board")
	check(not board.target(eye.position,(Chalk.CENTER + Chalk.RIGHT * .54-eye.position).normalized()).is_finite(),
		"board frames / surrounding wall are excluded")
	var blocker := StaticBody3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(.24,.24,.24)
	var collision := CollisionShape3D.new()
	collision.shape = box
	blocker.position = eye.position.lerp(Chalk.CENTER,.55)
	blocker.add_child(collision)
	world.add_child(blocker)
	await physics_frame
	await physics_frame
	check(not board.target(eye.position,-eye.basis.z).is_finite(), "a solid object blocks otherwise eligible drawing")
	blocker.queue_free()
	await process_frame
	await physics_frame

	items.set_item("chalk")
	check(items.throw_ordinary(eye.position,-eye.basis.z) and board.drawing, "ordinary Free action begins a stroke instead of throwing a prop")
	for i in range(1,6):
		eye.look_at(Chalk.CENTER + Chalk.RIGHT * (float(i) * .033))
		await physics_frame
		await physics_frame
	check(items.throw_ordinary(eye.position,-eye.basis.z) and not board.drawing and board.stroke_count() == 1, "ordinary second action closes and saves the stroke")
	check(board._completed.get_surface_count() == 1 and board._completed.get_aabb().size.length() >= .14,
		"the line rendered by the mesh has actual drawn segments")
	var reload := Chalk.new()
	reload.configure_storage(path)
	world.add_child(reload)
	check(reload.stroke_count() == 1, "validated stroke persists across session")
	reload.queue_free()

	items.set_item("eraser")
	eye.look_at(Chalk.CENTER + Chalk.RIGHT * .09)
	check(items.throw_ordinary(eye.position,-eye.basis.z) and board.stroke_count() == 0,
		"eraser ordinary action removes the aimed line from the actual board")
	var clean := Chalk.new()
	clean.configure_storage(path)
	world.add_child(clean)
	check(clean.stroke_count() == 0 and board._completed.get_surface_count() == 0, "erasure persists and removes rendered geometry")
	check(notices.has("Stroke erased"), "eraser gives honest English feedback")
	DirAccess.remove_absolute(ProjectSettings.globalize_path(path))
	if errors == 0: print("FREE_CHALK_BOARD PASS: pinned actual F3 board and standing floor, first-hit LOS, frames/back/obstructions rejected, real draw/erase mesh and durable local strokes")
	quit(1 if errors else 0)
