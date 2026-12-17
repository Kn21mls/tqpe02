extends SceneTree
## Starts normal Free Play in Boot, then positions the player at the pinned
## authored local furniture (never replaces the school). Genuine E/R and movement;
## does not claim a full route, rendered playtest, touch hardware or co-op.
const BOOT := preload("res://scenes/Boot.tscn")
const SchoolWorld := preload("res://scripts/world/SchoolWorld.gd")
const Player := preload("res://scripts/actors/player.gd")
const ROWS := [
	["leather_red#1lgoxff",40.0,1483,10],
	["wood_desk#uqipvu",24.0,48,4],
	["wood_desk#16dh5yk",24.0,48,4],
]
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


func _record(world: SchoolWorld, author_id: String) -> Dictionary:
	for entry: Dictionary in world.assets.manifest.furniture:
		if entry.id == author_id: return entry
	return {}


func _check_occupancy(world: SchoolWorld, body: RigidBody3D, components: int) -> void:
	var query := PhysicsShapeQueryParameters3D.new()
	query.collision_mask = 1 | 4
	query.exclude = [body.get_rid()]
	var count := 0
	var deepest := 0.0
	for node in body.get_children():
		if not node is CollisionShape3D: continue
		var collider := node as CollisionShape3D
		if not collider.shape is ConvexPolygonShape3D: continue
		count += 1
		query.shape = collider.shape
		query.transform = collider.global_transform
		var pairs := world.get_world_3d().direct_space_state.collide_shape(query,32)
		for i in range(0,pairs.size(),2):
			deepest = maxf(deepest,pairs[i].distance_to(pairs[i+1]))
	print("SOLO_FURNITURE_OCCUPANCY ",body.get_meta("author_id")," parts=",count," depth=",deepest)
	_check(count==components and deepest<0.045,
		"home has the authored hull count and no deep scenery/prop penetration")


func _stage(world: SchoolWorld, player: Player, body: RigidBody3D, from_x: float) -> bool:
	var record := _record(world,body.get_meta("author_id"))
	if record.is_empty(): return false
	var edge := float(record.max[0] if from_x>0.0 else record.min[0])
	var ground := Vector3(edge + from_x*0.62,float(record.min[1])+0.23,body.global_position.z)
	var ray := PhysicsRayQueryParameters3D.create(ground,ground+Vector3.DOWN*0.58,1)
	var floor := world.get_world_3d().direct_space_state.intersect_ray(ray)
	if floor.is_empty() or floor.normal.y<0.75: return false
	var position: Vector3 = floor.position
	var target := body.global_position
	target.y += (float(record.max[1])-float(record.min[1]))*0.18
	var difference := target - (position + Vector3.UP*1.62)
	var planar := Vector2(difference.x,difference.z)
	player.spawn(position,atan2(-difference.x,-difference.z),atan2(difference.y,planar.length()))
	world.track(position)
	await _frames(12)
	return player.is_on_floor()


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
	if not _check(is_instance_valid(props) and props.bodies.size()==ROWS.size(),"all audited Solo furniture exists once"):
		_exit()
		return
	for i in ROWS.size():
		var candidate: RigidBody3D = props.bodies[i]
		var entry: Array = ROWS[i]
		_check(candidate.get_meta("author_id", "")==entry[0] and candidate.mass==entry[1] and candidate.freeze,
			"pinned identity, mass and initial pose: "+String(entry[0]))
		_check_occupancy(world,candidate,entry[3])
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
	# Pausing releases the existing grip; moving to each fixture only positions
	# the player. Targets are the actual authored nodes and native collision.
	await _press(KEY_ESCAPE)
	_check(not props.is_gripping() and is_zero_approx(player.furniture_speed) and not game.running,
		"pause releases the grip and restores walk speed")
	_check(not game.furniture_action_prompt(false).contains("grip"),"paused controls do not advertise grab")
	_check(not game.turn_active_furniture(1.0),"rotate API is disabled while paused")
	await _press(KEY_ESCAPE)
	if not _check(game.running,"same game resumes before other furniture tests"):
		_exit()
		return
	var caps: Array[float] = []
	var idle_desk: RigidBody3D = props.bodies[2]
	var idle_home := idle_desk.global_transform
	for i in range(1,ROWS.size()):
		var body: RigidBody3D = props.bodies[i]
		var ident := String(ROWS[i][0])
		var from_x := -1.0
		if not _check(await _stage(world,player,body,from_x) and props.can_grab(),"real stable approach to "+ident): continue
		var start_at := body.global_position
		await _press(KEY_E)
		if not _check(game.is_holding_furniture() and props.get("_held")==body and not body.freeze,
				"normal Use grips the aimed object only: "+ident): continue
		caps.append(player.furniture_speed)
		var prev_x := body.global_position.x
		await _walk(KEY_W,38)
		var forward := body.global_position.x
		await _walk(KEY_S,34)
		var back := body.global_position.x
		var pushed := (prev_x-forward)*from_x
		var reversed := (back-forward)*from_x
		var before_turn := body.global_rotation.y
		_check(game.turn_active_furniture(1.0),"shared keyboard/touch rotate command can turn "+ident)
		await _frames(85)
		var turn_amount := angle_difference(before_turn,body.global_rotation.y)
		print("SOLO_FURNITURE_OBJECT ",ident," W=",pushed," S=",reversed,
			" yaw=",turn_amount," drift_y=",body.global_position.y-start_at.y)
		_check(pushed>0.12 and reversed>0.07 and absf(body.global_position.y-start_at.y)<0.095,
			"true reversible horizontal translation on authored collision: "+ident)
		_check(turn_amount>0.24 and turn_amount<1.12,"scaled rotation stays stable: "+ident)
		await _press(KEY_E)
		_check(not game.is_holding_furniture() and is_zero_approx(player.furniture_speed) and not game.turn_active_furniture(-1.0),
			"release restores controls and invalidates rotate: "+ident)
		if i == 1:
			_check(idle_desk.freeze and idle_desk.global_transform.is_equal_approx(idle_home),
				"manipulating the first desk does not wake or move the other")
	_check(caps.size()==2 and caps[0]>1.05 and caps[0]<=1.20 and is_equal_approx(caps[0],caps[1]),
		"both 24 kg desks use the same higher movement cap than the heavy sofa")
	var school := preload("res://scenes/world/SchoolWorld.tscn")
	boot.queue_free()
	await process_frame
	var hunt_world := school.instantiate()
	hunt_world.solo = true
	root.add_child(hunt_world)
	var counts := {}
	for body in hunt_world.furniture.get_children():
		if not body is StaticBody3D: continue
		var shape := body.get_node_or_null("Surface") as CollisionShape3D
		if shape != null and shape.shape is ConcavePolygonShape3D:
			counts[body.get_meta("author_id","")] = shape.shape.get_faces().size()/3
	_check(counts.size()==ROWS.size() and hunt_world.furniture.bodies.is_empty(),
		"non-Free Solo has no rigid furniture")
	for row: Array in ROWS:
		_check(counts.get(row[0],-1)==row[2],"exact original non-Free static faces: "+String(row[0]))
	hunt_world.queue_free()
	await process_frame
	var online_world := school.instantiate()
	root.add_child(online_world)
	_check(online_world.furniture==null,"shared authority profile never mounts Solo furniture")
	online_world.queue_free()
	await process_frame
	_exit()
