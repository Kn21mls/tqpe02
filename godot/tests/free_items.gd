extends SceneTree
## Real Control/input and physics nodes on a small known floor, independent of level traversal.
const Slots := preload("res://scripts/session/local_items.gd")
var errors := 0
var equipped: Array[String] = []
var openings: Array[bool] = []

func _initialize() -> void:
	run.call_deferred()

func check(condition: bool, label: String) -> void:
	if condition: return
	errors += 1
	printerr("FREE_ITEMS: ", label)

func key(code: Key, down := true, repeating := false) -> InputEventKey:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.pressed = down
	event.echo = repeating
	return event

func wall(parent: Node3D, at: Vector3, size: Vector3) -> StaticBody3D:
	var body := StaticBody3D.new()
	var coll := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = size
	coll.shape = box
	body.position = at
	body.add_child(coll)
	parent.add_child(body)
	return body

func latest(parent: Node3D, id: String) -> RigidBody3D:
	for i in range(parent.get_child_count()-1, -1, -1):
		var body := parent.get_child(i) as RigidBody3D
		if body != null and body.get_meta("school_item", "") == id: return body
	return null

func run() -> void:
	var world := Node3D.new()
	root.add_child(world)
	wall(world, Vector3(0, -.2, 0), Vector3(70, .4, 70))
	var barrier := wall(world, Vector3(-2, 1, 0), Vector3(.12, 2, 2))
	var wheel := Slots.new()
	world.add_child(wheel)
	wheel.configure(world, "en")
	var contacts: Array[Vector3] = []
	wheel.contact.connect(func(kind: StringName, at: Vector3) -> void:
		if kind == &"tap": contacts.append(at))
	wheel.equipped.connect(func(id: String) -> void: equipped.append(id))
	wheel.open_changed.connect(func(open: bool) -> void: openings.append(open))
	await process_frame
	await physics_frame

	check(Slots.IDS == ["plane","apple","paper","eraser","pencil","bottle","tennis","chalk"], "legacy slot names/order")
	check(Slots.sector(Vector2.ZERO) == -1, "wheel hub cancels")
	for i in Slots.IDS.size():
		var a := i * TAU / Slots.IDS.size()
		check(Slots.sector(Vector2(sin(a), -cos(a)) * 35.0) == i, "relative input sector %s" % i)
	check(wheel.handle_input(key(KEY_Q)) and wheel.wheel_open, "Q opens")
	check(wheel.handle_input(key(KEY_Q,true,true)) and wheel.choice == -1, "Q autorepeat never equips")
	wheel.handle_input(key(KEY_7))
	check(wheel.choice == 6, "number keys highlight expected slot")
	wheel.handle_input(key(KEY_Q,false))
	check(not wheel.wheel_open and wheel.selected == "tennis" and equipped == ["tennis"], "Q release equips once")
	check(openings == [true,false], "one pair of wheel lifecycle events")
	check(wheel.selection_hint().contains("Tennis ball"), "English item hint")
	wheel.handle_input(key(KEY_Q))
	wheel.handle_input(key(KEY_RIGHT))
	wheel.handle_input(key(KEY_ESCAPE))
	wheel.handle_input(key(KEY_Q,false))
	check(wheel.selected == "tennis" and equipped.size() == 1, "Esc and subsequent Q-up do not change slot")
	wheel.handle_input(key(KEY_Q))
	var relative := InputEventMouseMotion.new()
	relative.relative = Vector2(1,-55)
	wheel.handle_input(relative)
	wheel.handle_input(key(KEY_Q,false))
	check(wheel.selected == "plane", "pointer movement to north equips the existing plane")
	check(not wheel.throw_ordinary(Vector3(0,1.5,0),Vector3.FORWARD), "plane is not routed to ordinary physics")
	wheel.open_touch()
	var view := wheel.get_child(0) as Control
	var tap := InputEventScreenTouch.new()
	tap.index = 4
	tap.pressed = true
	tap.position = view.size * .5 + Vector2(0,155) * wheel._fit(view.size)
	wheel.handle_input(tap)
	tap.pressed = false
	wheel.handle_input(tap)
	check(not wheel.wheel_open and wheel.selected == "pencil", "touch picks a sector with the original item order")

	for i in range(1, Slots.IDS.size()):
		var id: String = Slots.IDS[i]
		wheel.set_item(id)
		check(wheel.throw_ordinary(Vector3(i*1.0,1.5,0),Vector3.FORWARD),"launch " + id)
		var body := latest(world,id)
		check(body != null and body.get_child_count() >= 2 and body.continuous_cd, "collision and visible mesh: " + id)
		if body != null:
			check(is_equal_approx(body.mass,Slots.MASSES[i]),"different mass: " + id)
			check(body.linear_velocity.z < (-.8 if id == "bottle" else -4.0), "launch velocity: " + id)

	wheel.set_item("tennis")
	check(not wheel.throw_ordinary(Vector3(-2,1.5,.15),Vector3.ZERO),"zero look action refused")
	check(not wheel.throw_ordinary(Vector3(-1.72,1.5,0),Vector3.LEFT),"solid wall blocks throw origin")
	check(not wheel.throw_ordinary(Vector3(-2,1.5,0),Vector3.RIGHT),"eye already inside wall cannot bypass spawn guard")
	barrier.queue_free()

	check(wheel.throw_ordinary(Vector3(-8,1.5,0),Vector3.FORWARD,true), "drop non-plane at rest")
	var drop := latest(world,"tennis")
	if drop != null:
		check(drop.linear_velocity.is_zero_approx(), "no forward impulse for drop")
		await physics_frame
		world.process_mode = Node.PROCESS_MODE_DISABLED
		await physics_frame
		var stopped := drop.position
		for _step in range(5): await physics_frame
		check(drop.position.is_equal_approx(stopped), "pause stops physical items")
		world.process_mode = Node.PROCESS_MODE_INHERIT
		var bounced := false
		for _step in range(80):
			await physics_frame
			if drop.linear_velocity.y > .5: bounced = true
		check(bounced and drop.position.y > 0.0, "real floor return with positive velocity and no floor tunneling")
		var foley := contacts.any(func(at: Vector3) -> bool: return absf(at.x + 8.0) < .2 and at.y < .18)
		check(foley, "actual floor impact emits a spatial foley event")
		drop.set("lifetime", Slots.TIME_TO_LIVE)
		await physics_frame
		await process_frame
		check(not is_instance_valid(drop) or drop.is_queued_for_deletion(), "expiry removes object")

	wheel.set_item("pencil")
	for i in range(20):
		check(wheel.throw_ordinary(Vector3(-20 + i*.5,2,4),Vector3.FORWARD), "bounded repeat throw %s"%i)
	await process_frame
	var live := 0
	for child in world.get_children():
		if child is RigidBody3D and not child.is_queued_for_deletion(): live += 1
	check(live == Slots.MAX_ACTIVE, "hard live-item budget %d, actual %d" % [Slots.MAX_ACTIVE,live])

	wheel.configure(world,"ru")
	wheel.set_item("tennis")
	check(wheel.selection_hint().contains("Теннисный мяч"), "Russian item hint")
	if errors == 0: print("FREE_ITEMS PASS: wheel keyboard/mouse/touch/cancel, 8 slots, 7 physical props, real floor bounce, pause, wall safety and 16 item budget")
	quit(1 if errors else 0)
