extends Node3D

signal door_changed(key: String, opened: bool, at: Vector3)
signal door_blocked(key: String)

const Assets := preload("res://scripts/world/SchoolAssets.gd")
const FootstepSurface := preload("res://scripts/world/FootstepSurface.gd")
const Zones := preload("res://scripts/world/SpatialZoneManager.gd")
const Door := preload("res://scripts/world/Door.gd")
const DOOR_SCENE := preload("res://scenes/world/Door.tscn")
const Furniture := preload("res://scripts/session/local_furniture.gd")
## Select before entering the tree. Peer rooms must retain the server profile.
@export var solo := false
var allow_dynamic_furniture := false
var markers: Dictionary = {}
var marker_directions: Dictionary = {}
var interactions: Dictionary = {}
var navigation: Dictionary = {}
var doors: Dictionary = {}
var assets := Assets.new()
var zones := Zones.new()
var furniture: Furniture
var _graph := AStar3D.new()
var _start := Vector3.ZERO
var _valid := false
var _door_parts: Array[Dictionary] = []
var _light_focus := Vector3.INF
var _light_clock := 0.0
var _map_has_footsteps := false
var _footstep_ray := PhysicsRayQueryParameters3D.new()


func _ready() -> void:
	if not assets.open(solo):
		return
	var index := assets.manifest
	_map_has_footsteps = index.tiles.any(func(tile: Dictionary) -> bool:
		return tile.collision is Dictionary and tile.collision.has("footsteps"))
	_footstep_ray.collision_mask = 1
	interactions = index.interactions
	navigation = index.navigation
	_start = Assets.vector(index.floors[index.map.defaultSpawnId])
	_register(index.map)
	if DisplayServer.get_name() != "headless":
		_install_pendants(index.lamps)
	_build_graph()
	if not _build_doors(index.doors):
		return
	if solo and not index.get("furniture", []).is_empty():
		furniture = Furniture.new()
		add_child(furniture)
		if not furniture.install(assets, index.furniture, allow_dynamic_furniture):
			return
	zones.configure($Zones, assets, _start, markers.hunter)
	_valid = true


func _register(map: Dictionary) -> void:
	var review: Dictionary = map.operatorsReview
	var records: Array = map.spawns.duplicate()
	records.append_array(review.seats)
	records.append_array([review.entry, review.screen])
	for record: Dictionary in records:
		markers[record.id] = Assets.vector(record.position)
		marker_directions[record.id] = Assets.vector(record.direction)
	markers[review.roomId] = (Assets.vector(review.bounds.min) + Assets.vector(review.bounds.max)) / 2
	for cover: Dictionary in interactions.covers:
		markers[cover.id] = Assets.vector(cover.entry)
	for leaf: Dictionary in interactions.doors:
		markers[leaf.key] = Assets.vector(leaf.center)


func _build_graph() -> void:
	_graph.reserve_space(navigation.nodes.size())
	for i in navigation.nodes.size():
		var row: Array = navigation.nodes[i]
		_graph.add_point(i, Vector3(row[2], row[3], row[4]))
	for i in navigation.links.size():
		for neighbor: float in navigation.links[i]:
			if i < int(neighbor):
				_graph.connect_points(i, int(neighbor))
	markers["hunter"] = _graph.get_point_position(navigation.hunter)
	for i in navigation.tasks.size():
		markers["task.%d" % i] = _graph.get_point_position(navigation.tasks[i])


func _build_doors(descriptor: Dictionary) -> bool:
	var surfaces := assets.read_surfaces(descriptor)
	var by_id := {}
	for record: Dictionary in interactions.doors:
		by_id[record.key] = record
	var start := 0
	for entry: Dictionary in descriptor.leaves:
		if not by_id.has(entry.id) or start + entry.parts.size() > surfaces.size():
			return assets.fail("Mismatched RC07 hinge " + entry.id)
		var leaf := DOOR_SCENE.instantiate() as Door
		leaf.configure(by_id[entry.id])
		for part: Dictionary in entry.parts:
			_door_parts.append({"leaf":leaf, "part":part, "surface":surfaces[start]})
			start += 1
		leaf.moved.connect(door_changed.emit)
		leaf.blocked.connect(door_blocked.emit)
		$Doors.add_child(leaf)
		doors[entry.id] = leaf
	if start != surfaces.size() or doors.size() != by_id.size():
		return assets.fail("RC07 door list does not match the hinge manifest")
	for leaf: Door in doors.values():
		if not leaf.pair.is_empty() and (not doors.has(leaf.pair) or doors[leaf.pair].pair != leaf.key):
			return assets.fail("RC07 broken hinge pair " + leaf.key)
	return true


func _process(delta: float) -> void:
	if not _valid or not assets.error_message.is_empty():
		return
	# Hinges and collision are permanent and already registered. Upload
	# their 240+ separate visual surfaces incrementally, even on Web.
	if not _door_parts.is_empty():
		var deadline := Time.get_ticks_usec() + Zones.BUDGET_USEC
		while not _door_parts.is_empty() and Time.get_ticks_usec() < deadline:
			var item: Dictionary = _door_parts.pop_back()
			var mesh := assets.add_part(item.leaf, item.part, item.surface)
			if mesh.get_surface_count() != 1:
				assets.fail("Broken door mesh " + item.leaf.key)
				return
		return
	zones.pump()
	_update_threshold_light(delta)


func _exit_tree() -> void:
	zones.dispose()


func spawn_point() -> Vector3:
	return _start


func track(point: Vector3) -> void:
	if _valid:
		zones.track(point)
		_light_focus = point + Vector3.UP


func track_actor(point: Vector3) -> void:
	if _valid:
		zones.track_actor(point)


func is_ready_for_play() -> bool:
	return _valid and _door_parts.is_empty() and zones.is_ready_for_play()


func is_ready_at(point: Vector3) -> bool:
	return _valid and _door_parts.is_empty() and zones.is_ready_at(point)


## Listen to the actual static collision face at foot contact, not to what
## happens to be visible or to a guessed room rectangle.
func footstep_surface_at(point: Vector3) -> StringName:
	if not _valid or not _map_has_footsteps or not point.is_finite():
		return &"hard"
	_footstep_ray.from = point + Vector3.UP * 0.16
	_footstep_ray.to = point + Vector3.DOWN * 0.40
	return FootstepSurface.for_hit(get_world_3d().direct_space_state.intersect_ray(_footstep_ray))


func path_between(start: Vector3, end: Vector3) -> PackedVector3Array:
	if not _valid:
		return PackedVector3Array()
	var first := _graph.get_closest_point(start)
	var last := _graph.get_closest_point(end)
	return _graph.get_point_path(first, last)


func door_at(origin: Vector3, direction: Vector3) -> String:
	if not _valid or direction.is_zero_approx():
		return ""
	var ray := PhysicsRayQueryParameters3D.create(origin, origin + direction.normalized() * 2.8, 1 | 4)
	var hit := get_world_3d().direct_space_state.intersect_ray(ray)
	var leaf := hit.get("collider") as Door
	return leaf.key if leaf else ""


func door_command(origin: Vector3, direction: Vector3) -> Dictionary:
	var key := door_at(origin, direction)
	if key.is_empty():
		return {}
	var leaf: Door = doors[key]
	return {"type":"door", "key":key, "side":leaf.side_from(origin)}


func use_door(origin: Vector3, direction: Vector3) -> bool:
	var request := door_command(origin, direction)
	if request.is_empty():
		return false
	var leaf: Door = doors[request.key]
	var side: int = 0 if leaf.is_open() else request.side
	leaf.set_side(side)
	if not leaf.pair.is_empty() and not leaf.independent:
		doors[leaf.pair].set_side(-side)
	return true


func apply_doors(doors_open: Array, immediate := false) -> void:
	var sides := {}
	for row: Variant in doors_open:
		if row is Array and row.size() == 2 and doors.has(row[0]) and row[1] in [-1,1]:
			sides[row[0]] = int(row[1])
	for key: String in doors:
		var leaf: Door = doors[key]
		leaf.set_side(sides.get(key, 0), immediate, true)


func _update_threshold_light(delta: float) -> void:
	# The nearest open threshold needs only a bounded fill, not a player light
	# or a shadow pass. Use the existing hinge state. Changing the viewed floor
	# does not make a light leak in from the next level.
	if not _light_focus.is_finite() or DisplayServer.get_name() == "headless":
		return
	_light_clock += delta
	if _light_clock < 0.10:
		return
	_light_clock = 0.0
	var closest := 5.2 * 5.2
	var light := Vector4.ZERO
	for entry: Dictionary in interactions.doors:
		var leaf: Door = doors[entry.key]
		if absf(leaf.angle) < 0.045:
			continue
		var at: Vector3 = markers[entry.key]
		if absf(at.y - _light_focus.y) > 1.25:
			continue
		var dsq := _light_focus.distance_squared_to(at)
		if dsq < closest:
			closest = dsq
			var amount := absf(sin(leaf.angle)) * (1.0 - smoothstep(12.0, 27.04, dsq))
			light = Vector4(at.x, at.y, at.z, amount)
	assets.set_doorway_light(light)


func _install_pendants(points: Array) -> void:
	var batch := MultiMesh.new()
	batch.transform_format = MultiMesh.TRANSFORM_3D
	var sheet := QuadMesh.new()
	sheet.size = Vector2(0.44, 0.44)
	var glow := ShaderMaterial.new()
	glow.shader = preload("res://scripts/world/Pendant.gdshader")
	sheet.material = glow
	batch.mesh = sheet
	batch.instance_count = points.size() / 3
	for i in batch.instance_count:
		var p := Vector3(points[3 * i], points[3 * i + 1], points[3 * i + 2])
		batch.set_instance_transform(i, Transform3D(Basis.IDENTITY, p))
	var lights := MultiMeshInstance3D.new()
	lights.name = "AtriumPendants"
	lights.multimesh = batch
	lights.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	lights.visibility_range_end = 30.0
	lights.visibility_range_end_margin = 2.0
	add_child(lights)
