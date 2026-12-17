extends SceneTree
## Exact map pin and real collision chunks; all scored shots launch through the normal item action toward an authored gym hoop.
const Assets := preload("res://scripts/world/SchoolAssets.gd")
const Court := preload("res://scripts/session/local_basketball.gd")
const Slots := preload("res://scripts/session/local_items.gd")

class CourtWorld extends Node3D:
	var assets := Assets.new()

var errors := 0

func _initialize() -> void:
	run.call_deferred()

func check(ok: bool, reason: String) -> void:
	if not ok:
		errors += 1
		printerr("FREE_BASKETBALL: ",reason)

func install(world: Node3D, raw: PackedByteArray) -> void:
	var shape := ConcavePolygonShape3D.new()
	shape.backface_collision = true
	shape.set_faces(raw.to_vector3_array())
	var child := CollisionShape3D.new()
	child.shape = shape
	var body := StaticBody3D.new()
	body.add_child(child)
	world.add_child(body)

# For the fixture find a reproducible input angle. The running game never
# aims or moves a ball toward the hoop; it just receives an ordinary look vector.
func estimate(eye: Vector3, look: Vector3, ring: Vector3) -> float:
	var p := eye+look*.38-Vector3.UP*.14
	var v := Court.shot_velocity(look)
	for _i in 125:
		var prior := p
		v = (v + Vector3.DOWN * (9.8/60.0)) * (1.0-.18/60.0)
		p += v / 60.0
		if prior.y > ring.y and p.y <= ring.y:
			var q := prior.lerp(p,(prior.y-ring.y)/(prior.y-p.y))
			return q.distance_squared_to(ring)
	return INF

func key(code: Key, down := true) -> InputEventKey:
	var event := InputEventKey.new()
	event.physical_keycode = code
	event.pressed = down
	return event

func run() -> void:
	var level := CourtWorld.new()
	root.add_child(level)
	if not level.assets.open(true):
		push_error("Generate and verify the existing Solo world assets first.")
		quit(1)
		return
	check(level.assets.manifest.map.geometry.sha256 == Court.MODEL,"exact checked-in model")
	var west: Vector3 = Court.GYM_RINGS[0]
	var installed := 0
	for tile: Dictionary in level.assets.manifest.tiles:
		if tile.collision == null: continue
		var lo := Assets.vector(tile.min)
		var hi := Assets.vector(tile.max)
		if maxf(lo.z-1,west.z) > hi.z+1 or west.z < lo.z-1 or hi.x < west.x-2.0 or lo.x > Court.GYM_RINGS[1].x+2.0: continue
		var raw := level.assets.block(tile.collision)
		if not raw.is_empty():
			install(level,raw)
			installed += 1
	check(installed >= 2,"validated collision in the real gym")
	var eye := Camera3D.new()
	level.add_child(eye)
	eye.position = Vector3(west.x + 3.75,1.62,west.z)
	eye.look_at(eye.position+Vector3.LEFT)
	await physics_frame
	await physics_frame

	var floor_ray := PhysicsRayQueryParameters3D.create(eye.position,eye.position-Vector3.UP*2.0,1)
	var gym_floor := level.get_world_3d().direct_space_state.intersect_ray(floor_ray)
	check(not gym_floor.is_empty() and gym_floor.normal.y > .8 and absf(gym_floor.position.y) < .035,
		"physical regulation-height eye is supported by the authored gym floor")
	if not gym_floor.is_empty(): eye.position.y = gym_floor.position.y + 1.62
	var items := Slots.new()
	level.add_child(items)
	items.configure(level,"en",eye)
	var notices: Array[String] = []
	var verified_scores: Array[int] = []
	items.basket_scored.connect(func(count: int) -> void: verified_scores.append(count))
	items.activity_notice.connect(func(s: String) -> void: notices.append(s))
	check(items.handle_input(key(KEY_Q)) and items.handle_input(key(KEY_9)) and items.handle_input(key(KEY_Q,false)),
		"the ninth slot equips through normal item input")
	check(items.selected == "basketball" and is_instance_valid(items._court), "existing gym hoops verified from packed collision")
	if not is_instance_valid(items._court):
		quit(1)
		return
	var court := items._court
	var path := "user://basket-proof-%d.cfg" % OS.get_process_id()
	court.configure_storage(path)
	check(court.rims.size() == 2 and court.get_child_count() == 0,
		"both existing hoops accepted, no fake visible or collidable targets added")
	court.rim = court.nearest(eye.position)
	check(not Court.crossed(court.rim-Vector3.UP,court.rim+Vector3.UP,court.rim),"upward crossing rejected")
	check(not Court.crossed(court.rim+Vector3(.17,1,0),court.rim+Vector3(.17,-1,0),court.rim),"rim-side crossing rejected")
	var aim_flat := (court.rim-eye.position)*Vector3(1,0,1)
	aim_flat = aim_flat.normalized()
	var options: Array[Dictionary] = []
	for i in 90:
		var pitch := .04 + .006 * i
		var look := aim_flat*cos(pitch)+Vector3.UP*sin(pitch)
		options.append({"cost":estimate(eye.position,look,court.rim),"direction":look})
	options.sort_custom(func(a: Dictionary,b: Dictionary) -> bool: return a.cost < b.cost)
	check(options[0].cost < .008,"a feasible shot can be aimed from the actual gym floor (error² %.5f)" % options[0].cost)
	var count_before := court.baskets
	check(items.throw_ordinary(eye.position, options[0].direction, true),"right-button drop works")
	for _i in 28: await physics_frame
	check(court.baskets == count_before,"dropping a ball cannot register a shot")
	check(items.handle_input(key(KEY_V)) and court.drill_phase == "ready","optional three-basket drill is armed without starting its clock")

	for shot_number in 3:
		var scored := false
		for guess in range(0,20,2):
			if not items.throw_ordinary(eye.position,options[guess].direction): continue
			for _i in 115:
				await physics_frame
				if court.baskets > count_before+shot_number:
					scored = true
					break
			if scored: break
		check(scored,"ordinary physically aimed basketball shot %d enters the hoop" % (shot_number+1))
		for _i in 90: await physics_frame
		check(court.baskets == count_before+shot_number+1,"a bounce cannot score the same shot twice")
	check(court.drill_phase == "completed" and court.drill_hits == 3 and court.drill_elapsed < 60.0,
		"three actual shots complete the sixty-second drill")
	var restored := Court.new()
	restored.configure_storage(path)
	level.add_child(restored)
	check(restored.best == 3 and restored.drill_best_ms > 0,"practice and session points reload only as local bests")
	check(verified_scores == [1,2,3] and items.basketball_baskets() == 3,
		"profile evidence comes only from committed physical baskets in score order")
	check(notices.any(func(value: String) -> bool: return value.begins_with("Basket")),"honest localized score update")
	DirAccess.remove_absolute(ProjectSettings.globalize_path(path))
	if errors == 0: print("FREE_BASKETBALL PASS: exact gym floor and existing real hoop collision, 3 ordinary descending baskets, no drop/edge/upward/duplicate scoring, timed challenge and durable records")
	quit(1 if errors else 0)
