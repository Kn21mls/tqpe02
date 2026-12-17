extends RefCounted
## Resident geometry is intentionally independent from global doors, navigation and gameplay IDs.

const Assets := preload("res://scripts/world/SchoolAssets.gd")
const FootstepSurface := preload("res://scripts/world/FootstepSurface.gd")
const SPAWN_RADIUS := 12.0
const PREFETCH := 30.0
const RETAIN := 39.0
const MAX_RESIDENT := 26
const BUDGET_USEC := 3200
var resident: Dictionary = {}
var pending: Array[Dictionary] = []
var _tiles: Array[Dictionary] = []
var _anchor := Vector3.INF
var _actor := Vector3.INF
var _owner: Node3D
var _assets: Assets
var _current: Dictionary = {}
var _parts: Array = []
var _cursor := 0
var _staging: Node3D
var _collision_root: Node3D
var _collision_pending: Array[Dictionary] = []
var physical_triangles := 0
var _retry: Dictionary = {}
var _initial: Array[String] = []
var _active := false
var evicted := 0
var loaded := 0


func configure(parent: Node3D, assets: Assets, start: Vector3, hunter: Vector3) -> void:
	_owner = parent
	_assets = assets
	_collision_root = Node3D.new()
	_collision_root.name = "PhysicalSchool"
	_owner.add_child(_collision_root)
	for tile: Dictionary in assets.manifest.tiles:
		_tiles.append(tile)
		if not tile.has("collision"):
			assets.fail("Missing RC07 physical layer. Regenerate with node godot/tools/world.mjs.")
			return
		if tile.collision != null:
			_collision_pending.append(tile)
		if tile.id == "shell" or _distance(tile, start) <= SPAWN_RADIUS or _distance(tile, hunter) <= 3.0:
			_initial.append(tile.id)
	track(start)


func is_ready_for_play() -> bool:
	if _active:
		return true
	if not _collision_pending.is_empty() or not _assets.error_message.is_empty():
		return false
	if physical_triangles != int(_assets.manifest.audit.collisionTriangles):
		return _assets.fail("Incomplete RC07 collision layer")
	for id in _initial:
		if not resident.has(id):
			return false
	_active = true
	return true


# Joining a room can place us far away from the menu's default spawn.
# The global physics and initial boot latch alone don't certify this view.
func is_ready_at(point: Vector3) -> bool:
	if not point.is_finite() or not _assets.error_message.is_empty() or not is_ready_for_play():
		return false
	var found := false
	for tile in _tiles:
		if _distance(tile, point) <= SPAWN_RADIUS:
			if not resident.has(tile.id):
				return false
			if tile.id != "shell":
				found = true
	return found


func _distance(tile: Dictionary, point: Vector3) -> float:
	if tile.id == "shell":
		return -1.0
	var nearest := Vector2(clampf(point.x, tile.min[0], tile.max[0]), clampf(point.z, tile.min[2], tile.max[2]))
	return nearest.distance_to(Vector2(point.x, point.z))


func track_actor(point: Vector3) -> void:
	if point == _actor or (_actor.is_finite() and _actor.distance_squared_to(point) < 1.0):
		return
	_actor = point
	track(_anchor, true)


func track(point: Vector3, force := false) -> void:
	if not force and _anchor.is_finite() and _anchor.distance_squared_to(point) < 1.0:
		return
	var ahead := point
	if _anchor.is_finite() and _anchor.distance_to(point) < 7.0:
		ahead += (point - _anchor).normalized() * 4.0
	_anchor = point
	pending.clear()
	for tile in _tiles:
		var distance := _distance(tile, point)
		tile["priority"] = minf(distance, _distance(tile, ahead) + 1.0)
		if _actor.is_finite() and _distance(tile, _actor) < 7.5:
			# Keep the pursuer’s surroundings visible across long sight lines.
			tile.priority = minf(tile.priority, _distance(tile, _actor) - 8.0)
			distance = 0.0
		if not _active and _initial.has(tile.id):
			tile.priority -= 100.0
		if resident.has(tile.id):
			if distance > RETAIN and (_active or not _initial.has(tile.id)):
				_remove(tile.id)
		elif tile.priority <= PREFETCH and tile.id != _current.get("id",""):
			pending.append(tile)
	if not _current.is_empty() and _current.priority > RETAIN:
		_cancel()
	pending.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return a.priority < b.priority)


func _remove(id: String) -> void:
	var old: Node3D = resident[id]
	resident.erase(id)
	_owner.remove_child(old)
	old.queue_free()
	evicted += 1


func _cancel() -> void:
	if is_instance_valid(_staging):
		_staging.free()
	_staging = null
	_current = {}
	_parts = []
	_cursor = 0


func dispose() -> void:
	_cancel()
	pending.clear()
	_collision_pending.clear()
	_collision_root = null
	resident.clear()
	_owner = null


func _begin() -> bool:
	if pending.is_empty():
		return false
	if resident.size() >= MAX_RESIDENT:
		var far := -1.0
		var discard := ""
		for tile in _tiles:
			if resident.has(tile.id) and tile.id != "shell" and tile.priority > far:
				far = tile.priority
				discard = tile.id
		if discard.is_empty() or far <= float(pending[0].priority) + 2.0:
			return false
		_remove(discard)
	_current = pending.pop_front()
	var attempts := int(_retry.get(_current.id, 0)) + 1
	_parts = _assets.read_surfaces(_current, attempts < 3)
	if _parts.size() != _current.parts.size():
		_retry[_current.id] = attempts
		if attempts < 3:
			pending.append(_current)
		elif _assets.error_message.is_empty():
			_assets.fail("Incomplete visual tile " + _current.id)
		_cancel()
		return false
	_retry.erase(_current.id)
	_staging = Node3D.new()
	_staging.name = "Zone_" + _current.id
	return true


# Build the persistent layer directly from packed world-space triangles.
# Visual chunk evictions never alter ground, sight rays, doors or AI collision.
func _install_collision(tile: Dictionary) -> bool:
	var data: Dictionary = tile.collision
	var raw := _assets.block(data)
	if raw.is_empty() or raw.size() % 36 != 0:
		return _assets.fail("Invalid collision tile " + tile.id)
	var faces := raw.to_vector3_array()
	var shell := ConcavePolygonShape3D.new()
	shell.backface_collision = true
	shell.set_faces(faces)
	var collider := CollisionShape3D.new()
	collider.shape = shell
	var body := StaticBody3D.new()
	body.name = "StaticSchool_" + tile.id
	body.collision_layer = 1
	body.collision_mask = 2 | 4
	if data.has("footsteps"):
		var runs := FootstepSurface.validated_runs(data.footsteps,faces.size() / 3)
		if not runs.is_empty():
			body.set_meta(FootstepSurface.METADATA,runs)
	body.add_child(collider)
	_collision_root.add_child(body)
	physical_triangles += faces.size() / 3
	return true


func pump() -> void:
	if not _assets.error_message.is_empty():
		return
	var deadline := Time.get_ticks_usec() + BUDGET_USEC
	while not _collision_pending.is_empty():
		if not _install_collision(_collision_pending.pop_front()):
			return
		if Time.get_ticks_usec() >= deadline:
			return
	# Spend the remaining budget on small adjacent chunks too. Large buffer
	# decodes/uploads remain atomic; don't charge another part after a spike.
	while Time.get_ticks_usec() < deadline:
		if _current.is_empty() and not _begin():
			return
		while _cursor < _parts.size():
			if Time.get_ticks_usec() >= deadline:
				return
			var part: Dictionary = _current.parts[_cursor]
			_assets.add_part(_staging, part, _parts[_cursor])
			if not _assets.error_message.is_empty():
				_cancel()
				return
			_parts[_cursor] = null
			_cursor += 1
		_owner.add_child(_staging)
		resident[_current.id] = _staging
		loaded += 1
		_staging = null
		_cancel()
