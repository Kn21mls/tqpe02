extends Node3D

signal door_changed(key: String, opened: bool, at: Vector3)
signal door_blocked(key: String)

const Assets := preload("res://scripts/world/SchoolAssets.gd")
const Zones := preload("res://scripts/world/SpatialZoneManager.gd")
const Door := preload("res://scripts/world/Door.gd")
const DOOR_SCENE := preload("res://scenes/world/Door.tscn")
## Select before entering the tree. Peer rooms must retain the server profile.
@export var solo := false
var markers: Dictionary = {}
var marker_directions: Dictionary = {}
var interactions: Dictionary = {}
var navigation: Dictionary = {}
var doors: Dictionary = {}
var assets := Assets.new()
var zones := Zones.new()
var _graph := AStar3D.new()
var _start := Vector3.ZERO
var _valid := false
var _door_parts: Array[Dictionary] = []


func _ready() -> void:
	if not assets.open(solo):
		return
	var index := assets.manifest
	interactions = index.interactions
	navigation = index.navigation
	_start = Assets.vector(index.floors[index.map.defaultSpawnId])
	_register(index.map)
	if DisplayServer.get_name() != "headless":
		_install_pendants(index.lamps)
	_build_graph()
	if not _build_doors(index.doors):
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


func _process(_delta: float) -> void:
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


func _exit_tree() -> void:
	zones.dispose()


func spawn_point() -> Vector3:
	return _start


func track(point: Vector3) -> void:
	if _valid:
		zones.track(point)


func track_actor(point: Vector3) -> void:
	if _valid:
		zones.track_actor(point)


func is_ready_for_play() -> bool:
	return _valid and _door_parts.is_empty() and zones.is_ready_for_play()


func is_ready_at(point: Vector3) -> bool:
	return _valid and _door_parts.is_empty() and zones.is_ready_at(point)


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


func _install_pendants(points: Array) -> void:
	var batch := MultiMesh.new()
	batch.transform_format = MultiMesh.TRANSFORM_3D
	var sheet := QuadMesh.new()
	sheet.size = Vector2(0.49, 0.49)
	var glow := ShaderMaterial.new()
	glow.shader = preload("res://scripts/world/Pendant.gdshader")
	glow.render_priority = 2 # Draw over panes after the depth-tested geometry.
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
	lights.visibility_range_end = 24.0
	lights.visibility_range_end_margin = 2.0
	add_child(lights)


# The two existing rockers share a circuit in local Free Play. A ray may not
# pass through a wall or a closed leaf. The player and capsule stay untouched.
func toggle_classroom(origin: Vector3, forward: Vector3) -> bool:
	if not solo or not markers.has("room.305"): return false
	if (origin.z - origin.x) * 0.70710678 >= 3.79: return false
	var point := Vector3(36.81905, 9.396, 42.17892)
	var delta := point - origin
	var distance := delta.length()
	var along := delta.dot(forward)
	if distance < 0.05 or distance > 1.8 or along <= 0.0 or delta.length_squared() - along*along > 0.0289:
		return false
	var ray := PhysicsRayQueryParameters3D.create(origin, point - delta.normalized()*0.015, 1 | 4)
	if not get_world_3d().direct_space_state.intersect_ray(ray).is_empty(): return false
	assets.set_classroom_light(not assets.classroom_on)
	return true


var _next_spill := 0
var _spill_leaf: Door
var _spill_center := Vector3.ZERO

func update_spill(eye: Vector3) -> void:
	var now := Time.get_ticks_msec()
	if now >= _next_spill:
		_next_spill = now + 420
		_spill_leaf = null
		var best := 100.0
		for leaf: Door in doors.values():
			if absf(leaf.angle) < 0.015: continue
			var center := leaf.closed * (leaf.get_node("Panel") as CollisionShape3D).position
			var d := eye.distance_squared_to(center)
			if d < best and absf(eye.y - center.y) < 1.95:
				_spill_leaf = leaf
				_spill_center = center
				best = d
	if not is_instance_valid(_spill_leaf):
		assets.set_doorway(Vector4.ZERO)
		return
	var gain := absf(sin(_spill_leaf.angle))*clampf((10.0-eye.distance_to(_spill_center))/3.0,0.0,1.0)
	assets.set_doorway(Vector4(_spill_center.x,_spill_center.y,_spill_center.z,gain))
