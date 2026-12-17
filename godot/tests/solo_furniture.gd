extends SceneTree
## Starts normal Free Play in Boot, then positions the player at the pinned
## authored sofa (not a replacement scene). Genuine E/R and movement input;
## does not claim a full route, rendered playtest, touch hardware or co-op.
const BOOT := preload("res://scenes/Boot.tscn")
var failures := 0
var checks := 0


func _initialize() -> void:
	_run.call_deferred()


func _check(condition: bool, label: String) -> bool:
	checks += 1
	if not condition:
		failures += 1
		push_error("SOLO_FURNITURE: "+label)
	return condition


func _frames(count: int) -> void:
	for i in count:
		await physics_frame


func _key(key: Key, pressed: bool) -> void:
	var event := InputEventKey.new()
	event.keycode = key
	event.physical_keycode = key
	event.pressed = pressed
	Input.parse_input_event(event)


func _press(key: Key) -> void:
	_key(key,true)
	await process_frame
	_key(key,false)
	await process_frame


func _walk(key: Key, count: int) -> void:
	_key(key,true)
	await _frames(count)
	_key(key,false)
	await _frames(7)


func _right_edge(sofa: RigidBody3D) -> float:
	var edge := -INF
	for child in sofa.get_children():
		if child is CollisionShape3D and child.shape is ConvexPolygonShape3D:
			var hull: ConvexPolygonShape3D = child.shape
			for vertex in hull.points:
				edge = maxf(edge,child.to_global(vertex).x)
	return edge


func _obstruction(world: Node3D, sofa: RigidBody3D, edge: float) -> void:
	var box := BoxShape3D.new()
	box.size = Vector3(0.36,2.0,4.0)
	var object := StaticBody3D.new()
	object.collision_layer = 1
	object.position = Vector3(edge+0.18,sofa.position.y,sofa.position.z)
	var shape := CollisionShape3D.new()
	shape.shape = box
	object.add_child(shape)
	world.add_child(object)


func _exit() -> void:
	print("SOLO_FURNITURE checks=",checks," failures=",failures)
	quit(0 if failures==0 else 1)


func _run() -> void:
	root.size = Vector2i(1280,720)
	var boot := BOOT.instantiate()
	root.add_child(boot)
	current_scene = boot
	await process_frame
	await _press(KEY_ENTER)
	var deadline := Time.get_ticks_msec()+18000
	while (not is_instance_valid(boot.game) or not boot.game.running or not boot.game.player.enabled) and Time.get_ticks_msec()<deadline:
		await process_frame
	var game = boot.game
	if not _check(is_instance_valid(game) and game.running and game.mode=="free" and not game.online,"ordinary Free Play boots"):
		_exit()
		return
	var world = game.world
	var player = game.player
	var props = world.furniture
	if not _check(is_instance_valid(props) and props.bodies.size()==1,"authored Solo sofa exists once"):
		_exit()
		return
	var sofa: RigidBody3D = props.bodies[0]
	var origin := sofa.global_position
	var home: Vector3 = origin + Vector3(-1.44,-0.3999,0.0)
	_check(sofa.mass==40.0 and sofa.freeze and sofa.get_meta("author_id","") == "leather_red#1lgoxff",
		"original verified 40 kg sofa starts fixed at its authored seat")
	player.spawn(home,-PI/2.0,-atan2(1.22,1.44))
	world.track(home)
	await _frames(12)
	if not _check(player.is_on_floor() and props.can_grab(),"interact ray hits existing sofa from supported corridor"):
		_exit()
		return
	await _press(KEY_E)
	if not _check(props.is_gripping() and not sofa.freeze and player.furniture_speed>0.0
			and player.furniture_speed<1.2,"ordinary E engages a real mass-limited grip"):
		_exit()
		return
	await _frames(25)
	_check(absf(sofa.global_position.x-origin.x) < 0.02,"idle grip produces no impulse")
	var start := sofa.global_position
	await _walk(KEY_W,62)
	var reached := sofa.global_position
	await _walk(KEY_S,54)
	var pulled := sofa.global_position
	await _walk(KEY_D,26)
	var slid := sofa.global_position
	print("SOLO_FURNITURE_TRANSLATION ",start," → ",reached," → ",pulled," → ",slid," player=",player.position," held=",props.is_gripping())
	_check(reached.x-start.x>0.12,"W pushes the rigid sofa")
	_check(reached.x-pulled.x>0.09,"S pulls the same rigid sofa")
	_check(absf(slid.z-pulled.z)>0.08,"D slides the same rigid sofa")
	var before := sofa.global_rotation.y
	await _press(KEY_R)
	var target_turn: float = props.get("_angle")
	await _frames(115)
	print("SOLO_FURNITURE_ROTATION ",angle_difference(before,sofa.global_rotation.y)," requested=",angle_difference(before,target_turn)," held=",props.is_gripping())
	_check(absf(angle_difference(before,sofa.global_rotation.y))>0.32,"R turns existing furniture without teleport")
	var edge := _right_edge(sofa)+0.12
	_obstruction(world,sofa,edge)
	await _frames(4)
	await _walk(KEY_W,62)
	print("SOLO_FURNITURE_OBSTRUCTION overlap=",_right_edge(sofa)-edge)
	_check(_right_edge(sofa)<=edge+0.04,"sustained grip does not force the sofa through a world solid")
	await _press(KEY_ESCAPE)
	_check(not props.is_gripping() and is_zero_approx(player.furniture_speed) and not game.running,
		"pause releases the grip and restores walk speed")
	_check(not game.furniture_action_prompt(false).contains("grip"),"paused controls do not advertise grab")
	var school := preload("res://scenes/world/SchoolWorld.tscn")
	boot.queue_free()
	await process_frame
	var hunt_world := school.instantiate()
	hunt_world.solo = true
	root.add_child(hunt_world)
	var frozen := hunt_world.furniture.get_node_or_null("AuthoredSofaStatic/Surface") as CollisionShape3D
	_check(frozen != null and frozen.shape is ConcavePolygonShape3D and frozen.shape.get_faces().size()==1483*3
		and hunt_world.furniture.bodies.is_empty(),"non-Free Solo keeps the original static sofa triangles")
	hunt_world.queue_free()
	await process_frame
	var online_world := school.instantiate()
	root.add_child(online_world)
	_check(online_world.furniture==null,"shared authority profile never mounts Solo furniture")
	online_world.queue_free()
	await process_frame
	_exit()
