extends SceneTree
const Items := preload("res://scripts/session/local_items.gd")
const Held := preload("res://scripts/session/free_item_view.gd")
const Paper := preload("res://scripts/session/paper_flight.gd")
var errors := 0

func _initialize() -> void:
	run.call_deferred()

func check(value: bool, description: String) -> void:
	if value: return
	printerr("FREE_ITEM_VIEW: ",description)
	errors += 1

func tap(code: Key, down: bool) -> InputEventKey:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.pressed = down
	return event

func wall(parent: Node3D, at: Vector3, bounds: Vector3) -> StaticBody3D:
	var obj := StaticBody3D.new()
	var coll := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = bounds
	coll.shape = box
	obj.position = at
	obj.add_child(coll)
	parent.add_child(obj)
	return obj

func frame_view(items: Items, reduced := false, allowed := true, plane_ready := true, time := 0.0) -> void:
	for i in maxi(1,ceili(time/.04)):
		items.update_item_view(allowed,reduced,plane_ready,minf(.04,time))

func run() -> void:
	var screen := SubViewport.new()
	screen.size = Vector2i(1280,720)
	screen.own_world_3d = true
	root.add_child(screen)
	var world := Node3D.new()
	screen.add_child(world)
	var eyes := Camera3D.new()
	eyes.near = .045
	eyes.position = Vector3(.25,1.62,1.0)
	world.add_child(eyes)
	eyes.make_current()
	var items := Items.new()
	world.add_child(items)
	items.configure(world,"en",eyes)
	var held := eyes.get_node_or_null("FreeItemView") as Held
	check(held != null and not held.visible,"no empty viewmodel on first entry")
	if not held:
		quit(1)
		return
	var aim := eyes.global_transform
	items.handle_input(tap(KEY_Q,true))
	items.handle_input(tap(KEY_6,true))
	items.handle_input(tap(KEY_Q,false))
	frame_view(items)
	check(items.selected == "bottle" and held.visible and held.get_child_count() == 1,"real Q flow equips a visible built bottle")
	check(held.find_children("*","MeshInstance3D",true,false).size() == 5,"held and physical bottle use exact model recipe")
	check(held.find_children("*","CollisionObject3D",true,false).is_empty(),"viewmodel cannot collide or consume interactions")
	var center := eyes.unproject_position(held.global_position)
	check(center.distance_to(Vector2(screen.size)*Vector2(.78,.82)) < 1.0,"held prop stays below and right of crosshair")
	for size: Vector2i in [Vector2i(740,360), Vector2i(320,568), Vector2i(1024,768), Vector2i(1920,1080)]:
		screen.size = size
		eyes.fov = 58.0 if size.x < 400 else 94.0
		await process_frame
		frame_view(items)
		var at := eyes.unproject_position(held.global_position) / Vector2(size)
		check(is_finite(at.x) and at.x > .68 and at.x < .85 and absf(at.y-.82) < .02,"landscape and portrait can frame the prop at changed FOV: "+str(size))
	check(eyes.global_transform == aim,"viewmodel never mutates aim/physics transform")
	items.handle_input(tap(KEY_Q,true))
	check(not held.visible,"wheel masks held prop immediately")
	items.handle_input(tap(KEY_ESCAPE,true))
	frame_view(items)
	check(held.visible,"cancel wheel retains real equipped model")
	items.set_active(false)
	check(not held.visible,"pause releases presentation immediately")
	items.set_active(true)
	frame_view(items,false,false)
	check(not held.visible,"cover and furniture grip mask viewmodel")
	frame_view(items)
	check(held.visible,"normal play restores the same model")

	var block := wall(world,eyes.global_position+Vector3.FORWARD*.18,Vector3(2,2,.1))
	await physics_frame
	await physics_frame
	var before := held.position
	check(not items.throw_ordinary(eyes.global_position,-eyes.global_basis.z) and held.visible
		and held.position.is_equal_approx(before),"world-blocked throw never simulates release")
	block.queue_free()
	await process_frame
	await physics_frame
	check(items.throw_ordinary(eyes.global_position,-eyes.global_basis.z) and not held.visible,"ordinary throw hides copy while real rigidbody launches")
	var shots := world.find_children("FreeItem_bottle","RigidBody3D",false,false)
	check(shots.size() == 1 and (shots[0] as RigidBody3D).linear_velocity.z < 0.0,"known physical throw received unmodified camera direction")
	frame_view(items,false,true,true,.13)
	check(held.visible and held.position.y < before.y-.015,"accepted release smoothly lowers and then returns")
	frame_view(items,false,true,true,.20)
	check(held.visible and held.position.is_equal_approx(before),"transient gesture settles without moving the eyes")
	frame_view(items,true)
	check(items.throw_ordinary(eyes.global_position+Vector3(-4,0,0),-eyes.global_basis.z,true) and not held.visible,"physical drop also suppresses duplicate")
	frame_view(items,true,true,true,.13)
	check(held.visible and held.position.is_equal_approx(before),"reduced motion never shifts held prop")

	items.set_item("plane")
	frame_view(items)
	var mdl := held.find_children("*","MeshInstance3D",true,false)
	var authored := Paper.make_visual()
	check(mdl.size() == 1 and (mdl[0] as MeshInstance3D).mesh.get_aabb() == authored.mesh.get_aabb(),
		"paper plane source mesh matches flight")
	authored.free()
	frame_view(items,false,true,false)
	check(not held.visible,"real in-flight paper keeps a second visual copy hidden")
	frame_view(items)
	check(held.visible and held.get_child_count() == 1,"landing returns only the selected item")
	items.set_item("eraser")
	items.set_item("paper")
	items.set_item("apple")
	frame_view(items)
	check(held.visible and held.get_child_count() == 1,"rapid equip cannot leave stale props")
	items.set_item("")
	check(not held.visible and held.get_child_count() == 0,"holster removes prop without affecting real world bodies")
	items.queue_free()
	await process_frame
	await process_frame
	check(eyes.get_child_count() == 0,"teardown disconnects camera-mounted presentation")
	print("FREE_ITEM_VIEW %s: real Q selection · native throw/blocked/drop · same plane geometry · off-axis/no colliders · viewport/FOV · pause/cover/wheel · reduced motion · teardown" % ("PASS" if errors == 0 else "FAIL"))
	quit(errors)
