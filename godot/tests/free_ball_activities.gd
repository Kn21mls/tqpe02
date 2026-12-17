extends SceneTree
## Real GodotPhysics3D bodies; deterministic tests also exercise invalid evidence.
const Slots := preload("res://scripts/session/local_items.gd")
const Rules := preload("res://scripts/session/ball_activities.gd")

var errors := 0

func _initialize() -> void:
	run.call_deferred()

func check(value: bool, label: String) -> void:
	if not value:
		errors += 1
		printerr("FREE_BALL_ACTIVITIES: ", label)

func box(parent: Node3D, at: Vector3, size: Vector3) -> StaticBody3D:
	var body := StaticBody3D.new()
	var shape := BoxShape3D.new()
	var col := CollisionShape3D.new()
	shape.size = size
	col.shape = shape
	body.position = at
	body.add_child(col)
	parent.add_child(body)
	return body

func practice_key() -> InputEventKey:
	var key := InputEventKey.new()
	key.physical_keycode = KEY_V
	key.pressed = true
	return key

func run() -> void:
	var path := "user://free-ball-activities-fixture-%d.cfg" % OS.get_process_id()
	var rules := Rules.new(path)
	rules.start_bottle()
	for _i in 20: rules.sample_bottle(.02, 1.0, true, 0.0, 0.0)
	check(rules.bottle_phase == "missed" and rules.bottle_streak == 0, "upright without an actual inversion is not a flip")
	rules.start_bottle()
	rules.sample_bottle(.012, -.8, false, 5.0, 2.0)
	for _i in 11: rules.sample_bottle(.02, 1.0, true, 0.0, 0.0)
	rules.sample_bottle(.02, 1.0, false, 0.0, 0.0)
	for _i in 11: rules.sample_bottle(.02, 1.0, true, 0.0, 0.0)
	check(rules.bottle_phase == "flight", "jitter resets the settling window")
	for _i in 6: rules.sample_bottle(.02, 1.0, true, 0.0, 0.0)
	check(rules.bottle_phase == "landed" and rules.bottle_best == 1, "supported inverted and returned bottle earns once")
	check(Rules.tennis_surface(Vector3.RIGHT, Vector3(-5,0,0), Vector3(3,0,0)) == "wall", "wall reflection geometry")
	check(Rules.tennis_surface(Vector3.RIGHT, Vector3(-5,0,0), Vector3(-3,0,0)) == "", "slowing toward a wall is not a reflection")
	check(Rules.tennis_surface(Vector3.UP, Vector3(0,-5,0), Vector3(0,3,0)) == "floor", "floor impact not wall")
	rules.start_tennis()
	rules.tennis_reach()
	check(not rules.tennis_can_catch(), "cannot catch a throw before its reflection")
	rules.tennis_contact("wall")
	rules.tennis_contact("wall")
	check(rules.tennis_streak == 1 and rules.catch_tennis(), "same ball scores its reflection once, one clean catch")
	rules.start_tennis()
	rules.tennis_contact("wall")
	rules.tennis_contact("support")
	rules.tennis_reach()
	check(not rules.catch_tennis() and rules.clean_streak == 0, "touching floor breaks clean streak even before Bounce")
	var loaded := Rules.new(path)
	check(loaded.bottle_best == 1 and loaded.tennis_best == 2 and loaded.clean_best == 1, "records persist; series do not")
	check(loaded.bottle_streak == 0 and loaded.tennis_streak == 0, "new session begins with zero streaks")
	check(loaded.start_drill("bottle"), "optional bottle drill can begin while no object is in flight")
	for _i in 5:
		loaded.start_bottle()
		loaded.finish_bottle(false)
	loaded.start_bottle()
	loaded.finish_bottle(true)
	check(loaded.drill_phase == "failed" and loaded.drill_attempts == 5 and loaded.drill_score == 0,
		"five unsuccessful attempts end the drill; later free throws do not rewrite its result")
	check(loaded.start_drill("tennis"), "optional tennis drill restarted without adopting past outcomes")
	for _i in 3:
		loaded.start_tennis()
		loaded.tick_drill(.625)
		loaded.tennis_contact("wall")
		loaded.tennis_reach()
		check(loaded.catch_tennis(), "certified clean drill catch")
	check(loaded.drill_phase == "completed" and loaded.volley_elapsed_ms == 1875,
		"three clean catches complete a fresh timed drill")
	check(Rules.new(path).volley_best_ms == 1875, "separate best clean drill time persists locally")
	DirAccess.remove_absolute(ProjectSettings.globalize_path(path))

	var world := Node3D.new()
	root.add_child(world)
	box(world, Vector3(0,-.2,0), Vector3(32,.40,32))
	box(world, Vector3(0,1.7,-2.0), Vector3(10,3.4,.16))
	var items := Slots.new()
	items.activities = Rules.new("")
	world.add_child(items)
	items.configure(world, "en")
	var notices: Array[String] = []
	items.activity_notice.connect(func(text: String) -> void: notices.append(text))
	await physics_frame
	await physics_frame

	items.set_item("tennis")
	var eye := Vector3(0,1.5,0)
	var forward := Vector3(0,.08,-1).normalized()
	check(items.handle_input(practice_key()), "V starts an opt-in volley drill via ordinary item input")
	for n in 3:
		check(items.throw_ordinary(eye,forward), "launch a physical tennis ball at a wall")
		var count := world.get_child_count()
		check(items.throw_ordinary(eye,forward), "second click reaches rather than spawns")
		check(world.get_child_count() == count, "reach cannot spawn another ball")
		for _i in 110:
			await physics_frame
			if items.activities.tennis_phase == "ready" or not items.activities.tennis_tracking(): break
			if items.activities.tennis_phase == "returned" and is_instance_valid(items._tennis):
				var aim := (items._tennis.global_position-eye).normalized()
				items.throw_ordinary(eye, aim)
		check(items.activities.tennis_best == n + 1 and items.activities.clean_best == n + 1,
			"real floor-free wall reflection and reach produce recorded catch %d" % (n + 1))
	check(items.activities.drill_phase == "completed" and items.activities.volley_elapsed_ms > 0,
		"the earned clean-volley drill completes through three real throws and catches")
	check(notices.any(func(line: String) -> bool: return line.begins_with("Clean catch")), "real catch informs the player")

	check(items.throw_ordinary(Vector3(0,1.45,1), Vector3(0,-.8,1).normalized()), "launch away from wall into floor")
	for _i in 110:
		await physics_frame
		if not items.activities.tennis_tracking(): break
	check(items.activities.tennis_phase == "missed" and items.activities.tennis_streak == 0, "real floor-first collision ends rally")
	check(items.activities.tennis_best == 3, "missing cannot lower personal record")

	items.set_item("bottle")
	check(items.handle_input(practice_key()), "V starts the opt-in bottle drill")
	for i in 2:
		# Nominal standing camera above a level floor. These are real
		# 3.4° and 7.4° inputs, not a forced pose or a mocked contact.
		var at := Vector3(.4 + 1.55 * i, 1.5, 3)
		check(items.throw_ordinary(at, Vector3(0,.06 + .07 * i,1)), "real flip launch %d" % i)
		for _n in 410:
			await physics_frame
			if items.activities.bottle_phase != "flight": break
		check(items.activities.bottle_phase == "landed" and items.activities.bottle_best == i + 1,
			"the actual thrown bottle overturns and settles upright, streak %d" % (i + 1))
	check(items.throw_ordinary(Vector3(4,1.5,4),Vector3(0,-.3,1)),"poorly timed real flip")
	for _n in 410:
		await physics_frame
		if items.activities.bottle_phase != "flight": break
	check(items.activities.bottle_phase == "missed" and items.activities.bottle_streak == 0 and items.activities.bottle_best == 2,
		"a genuine failed flip resets only the series")
	check(items.throw_ordinary(Vector3(6.6,1.5,3),Vector3(0,.34,1)), "retry the real flip")
	for _n in 410:
		await physics_frame
		if items.activities.bottle_phase != "flight": break
	check(items.activities.drill_phase == "completed" and items.activities.drill_score == 3 and items.activities.drill_attempts == 4,
		"three real flips finish the opt-in 3-of-5 drill, with a genuine failed attempt")
	check(notices.any(func(line: String) -> bool: return line.contains("Landed upright")), "real flip informs the player")

	if errors == 0: print("FREE_BALL_ACTIVITIES PASS: physical floor-free rebound/catch, floor-first miss, real settled flip, rejected fake evidence, local durable PB, 3-of-5 flip and timed 3-catch drills")
	quit(1 if errors else 0)
