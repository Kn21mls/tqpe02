extends SceneTree
## Use the real pinned map and GodotPhysics3D, not a room rectangle or the
## visible sector LOD. Coordinates are derived from the packed floor faces.
const Contact := preload("res://scripts/world/FootstepSurface.gd")
const World := preload("res://scripts/world/SchoolWorld.gd")
const WORLD := preload("res://scenes/world/SchoolWorld.tscn")

var failures := 0

func _initialize() -> void:
	run.call_deferred()


func check(ok: bool, label: String) -> void:
	if not ok:
		failures += 1
		push_error("FOOTSTEP_SURFACES: " + label)


func profile(solo: bool) -> void:
	var world := WORLD.instantiate() as World
	world.solo = solo
	root.add_child(world)
	var deadline := Time.get_ticks_msec() + 22000
	while not world.is_ready_for_play() and world.assets.error_message.is_empty() and Time.get_ticks_msec() < deadline:
		await process_frame
	var ready := world.is_ready_for_play()
	check(ready,"World ready")
	if not ready:
		world.queue_free()
		return
	await physics_frame
	check(world.footstep_surface_at(world.spawn_point()) == &"hard","Atrium remains hard")
	check(world.footstep_surface_at(Vector3.INF) == &"hard","Invalid query defaults to hard")
	var witnessed := {}
	for tile: Dictionary in world.assets.manifest.tiles:
		var collision: Variant = tile.collision
		if not collision is Dictionary or not collision.has("footsteps"):
			continue
		var wanted := false
		for i in range(2,collision.footsteps.size(),3):
			if not witnessed.has(Contact.BANKS[int(collision.footsteps[i])]):
				wanted = true
				break
		if not wanted:
			continue
		var faces := world.assets.block(collision).to_vector3_array()
		for i in range(0,collision.footsteps.size(),3):
			var bank: StringName = Contact.BANKS[int(collision.footsteps[i+2])]
			if witnessed.has(bank):
				continue
			var first := int(collision.footsteps[i])
			var end := int(collision.footsteps[i+1])
			for face in [first,(first+end-1)/2,end-1]:
				var v := int(face)*3
				var point := (faces[v]+faces[v+1]+faces[v+2])/3.0
				if world.footstep_surface_at(point) == bank:
					witnessed[bank] = true
					break
		if witnessed.size() == Contact.BANKS.size()-1:
			break
	for bank: StringName in Contact.BANKS.slice(1):
		check(witnessed.has(bank),"Profile %s: supported contact for %s" % [solo,bank])
	check(world.zones.physical_triangles == int(world.assets.manifest.audit.collisionTriangles),"Collision inventory unchanged")
	print("FOOTSTEP_SURFACES solo=",solo," actual_contact_banks=",witnessed.keys())
	world.queue_free()
	await process_frame


func run() -> void:
	check(Contact.validated_runs([0.0,1.0,2.0,4.0,5.0,4.0],5).size()==6,"JSON numbers parsed")
	check(Contact.validated_runs([0,1,2,0,2,4],5).is_empty(),"Overlapping metadata rejected")
	check(Contact.validated_runs([0,2,7],5).is_empty(),"Unknown bank rejected")
	check(Contact.validated_runs([0,6,4],5).is_empty(),"Metadata out of bounds rejected")
	check(Contact.validated_runs([0,1.5,2],5).is_empty(),"Fractional indices rejected")
	await profile(false)
	await profile(true)
	print("FOOTSTEP_SURFACES ", "PASS" if not failures else "FAIL", " failures=", failures)
	quit(0 if not failures else 1)
