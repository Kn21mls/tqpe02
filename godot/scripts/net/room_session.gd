extends "res://scripts/net/room_transport.gd"
## RoomHub controls spawns, doors, concealment and round transitions. Boot owns
## the screen, pause and input gates; this adapter never enables the player.
signal cover_changed(key: String)
signal shove_notice(kind: String)

const Peers := preload("res://scripts/net/peers.gd")
const Shove := preload("res://scripts/net/player_shove.gd")
var _shove := Shove.new()
var _shove_seq := -1
var _shove_until := 0
var _stand_seq := -1
var _stand_until := 0
var _stand_attempt := 0
const DRIFT_LIMIT_SQ := 1.25 * 1.25
const DRIFT_HOLD_MS := 420
var peers: Peers
var _world: Node3D
var _player: CharacterBody3D
var _camera: Camera3D
var _director: Node
var _round := -1
var _doors_revision := -2
var _cover := ""
var _cover_entries: Dictionary = {}
var _ready_at := 0
var _ready_seq := -1
var _cover_seq := -1
var _drift_since := -1
var _reattach := false
var _placement_pending := true
var _placement := Vector3.INF
var _placement_loaded := false


func _init() -> void:
	updated.connect(_sync)
	message.connect(_on_message)
	status.connect(_on_status)


func admission() -> Dictionary:
	var packet := super()
	# The base and fallback client cannot recover from a forced fall.
	packet.shove = true # A code can resolve to Chaos even from another picker.
	return packet


func bind_game(world: Node3D, player: CharacterBody3D, camera: Camera3D, director: Node) -> void:
	unbind_game()
	_world = world
	_player = player
	_camera = camera
	_director = director
	_director.connect("command", command)
	peers = Peers.new()
	peers.name = "RoomPeers"
	world.add_child(peers)
	for spot: Dictionary in world.get("interactions").get("covers", []):
		var eye: Array = spot.entry
		_cover_entries[spot.id] = Vector3(eye[0], eye[1] - 1.62, eye[2])
	if not snapshot.is_empty():
		_sync(snapshot)


func unbind_game() -> void:
	if is_instance_valid(_player) and mode == "chaos": _player.call("clear_network_fall")
	_shove.reset()
	_shove_seq = -1
	_shove_until = 0
	_stand_seq = -1
	_stand_until = 0
	_stand_attempt = 0
	if is_instance_valid(_director) and _director.is_connected("command", command):
		_director.disconnect("command", command)
	if is_instance_valid(peers):
		peers.hide()
		peers.set_process(false)
		peers.queue_free()
	peers = null
	_world = null
	_player = null
	_camera = null
	_director = null
	_round = -1
	_doors_revision = -2
	_cover_entries.clear()
	_cover = ""
	_ready_at = 0
	_ready_seq = -1
	_cover_seq = -1
	_drift_since = -1
	_reattach = false
	_placement_pending = true
	_placement = Vector3.INF
	_placement_loaded = false


func leave() -> void:
	unbind_game()
	super()


func _placement_ready() -> bool:
	if _placement_pending or not _placement.is_finite() or not is_instance_valid(_world):
		return false
	if _placement_loaded:
		return true
	if _world.has_method("is_ready_at"):
		_placement_loaded = _world.call("is_ready_at",_placement) == true
	else:
		_placement_loaded = _world.call("is_ready_for_play") == true
	return _placement_loaded


func can_move() -> bool:
	if not is_instance_valid(_player) or not synchronized() or _cover != "" or not _placement_ready():
		return false
	var game: Dictionary = snapshot.game
	if not game.has("spawn") or game.get("seekWatching", false) or player_id in game.get("caught", []):
		return false
	if not _shove.fallen.is_empty() or game.get("myFall") != null or game.get("myShove") != null or game.get("carriedBy") != null:
		return false
	if game.phase == "prep":
		return mode != "chaos" and game.get("role") not in ["monitor", "seeker"]
	return game.phase == "round"


func use_cover(key := "") -> bool:
	if mode == "operators" or not synchronized() or not is_instance_valid(_player):
		return false
	if _cover_seq >= 0 and pending.has(_cover_seq):
		return true
	if _cover != "":
		if not _cover_entries.has(_cover):
			return false
		var feet: Vector3 = _cover_entries[_cover]
		_cover_seq = command({"type":"cover-leave", "key":_cover, "feet":[feet.x, feet.y, feet.z]})
	elif key != "" and _cover_entries.has(key) and can_move():
		if snapshot.game.get("role") in ["monitor", "seeker"] or key in snapshot.game.get("busyCovers", []):
			return false
		_cover_seq = command({"type":"cover-enter", "key":key})
	else:
		return false
	return _cover_seq > 0


func shove_action() -> String:
	if mode != "chaos" or not synchronized() or not is_instance_valid(_player) or snapshot.game.phase != "round":
		return ""
	if not _shove.fallen.is_empty():
		if snapshot.game.get("carriedBy") != null: return ""
		return "rise" if _shove.can_rise() and not pending.has(_stand_seq) else "down"
	return "shove" if _aimed_shove() != "" else ""


func use_shove_action(wanted: String) -> bool:
	if mode != "chaos" or not synchronized() or not is_instance_valid(_player) or snapshot.game.phase != "round":
		return false
	var now := Time.get_ticks_msec()
	if wanted == "rise":
		if shove_action() != "rise" or now < _stand_until: return false
		var fall := _shove.fallen
		var spot: Array = _player.call("network_stand_pose",fall.feet,fall.yaw,_stand_attempt)
		_stand_until = now + 650
		_stand_attempt += 1
		if spot.is_empty():
			shove_notice.emit("blocked")
			return false
		_stand_seq = command({"type":"stand","pose":spot})
		return _stand_seq > 0
	if wanted != "shove" or now < _shove_until or pending.has(_shove_seq): return false
	var target := _aimed_shove()
	if target.is_empty(): return false
	_shove_seq = command({"type":"shove","target":target})
	if _shove_seq <= 0: return false
	_shove_until = now + 350
	return true


func _aimed_shove() -> String:
	if not can_move() or not _player.is_on_floor() or not bool(_player.get("enabled")) or float(_player.get("furniture_speed")) > 0.0: return ""
	# Preserve the original client's no-shove-while-holding affordance.
	var items: Variant = snapshot.game.get("items")
	if items is Array:
		for item: Variant in items:
			if item is Dictionary and item.get("owner") == player_id: return ""
	return Shove.aimed_target(snapshot,player_id,_player.global_position,_player.rotation.y,_shove_clear)


func _shove_clear(a: Vector3, b: Vector3) -> bool:
	var start := a + Vector3.UP * 1.04
	var end := b + Vector3.UP * 1.04
	var ray := PhysicsRayQueryParameters3D.create(start,end,5)
	ray.hit_back_faces = true
	return _player.get_world_3d().direct_space_state.intersect_ray(ray).is_empty()


func _apply_shove(update: Dictionary) -> void:
	match update.get("action"):
		"fall":
			_stand_attempt = 0
			_stand_seq = -1
			_stand_until = 0
			_drift_since = -1
			_player.call("begin_network_fall",update.feet,update.yaw,update.impulse)
		"stand":
			var data: Array = update.pose
			var point := Vector3(data[0],data[1],data[2])
			_placement = point
			_placement_loaded = false
			_world.call("track",point)
			_player.call("finish_network_fall",point,data[3])
			_drift_since = -1
		"clear":
			_player.call("clear_network_fall")


func _on_status(info: String) -> void:
	if info == "reconnecting":
		_reattach = true
		_placement_pending = true
		_drift_since = -1
		if is_instance_valid(peers):
			# Don't remember a previous visible pose during Seek disconnection.
			peers.sync({"players":[]}, player_id)


func _on_message(packet: Dictionary) -> void:
	if not is_instance_valid(_director):
		return
	if packet.get("type") == "command-ack" and packet.get("seq") == _ready_seq:
		if packet.accepted:
			_ready_at = -1
		else:
			_ready_at = Time.get_ticks_msec() + 750
	if mode == "chaos":
		if packet.get("type") == "event" and snapshot.get("game",{}).get("phase") == "round":
			_apply_shove(_shove.event(packet,player_id,_round))
		elif packet.get("type") == "command-ack":
			if packet.get("seq") == _shove_seq:
				shove_notice.emit("shoved" if packet.accepted else "refused")
			elif packet.get("seq") == _stand_seq and not packet.accepted:
				shove_notice.emit("blocked")
	_director.call("handle_event", packet)


func _spawn(data: Array, preserve_aim := false) -> void:
	var point := Vector3(data[0], data[1], data[2])
	_placement = point
	_placement_loaded = false
	_placement_pending = false
	_world.call("track", point)
	_player.call("spawn", point, _player.rotation.y if preserve_aim else data[3], _camera.rotation.x if preserve_aim else 0.0)
	_drift_since = -1


func _sync(packet: Dictionary) -> void:
	if not synchronized() or not is_instance_valid(_world) or not is_instance_valid(_director):
		return
	var game: Dictionary = packet.game
	if _round >= 0 and int(game.round) != _round:
		# On rematch Boot replaces the entire GameSession. The previous
		# world must never acknowledge readiness on behalf of the new one.
		unbind_game()
		return
	var own_pose: Array = []
	for entry: Dictionary in packet.players:
		if entry.id == player_id and entry.get("pose") != null:
			own_pose = entry.pose
			break
	var first := _round < 0
	_round = int(game.round)
	var revision := int(game.get("schoolRevision", 0))
	if revision != _doors_revision or _reattach:
		_world.call("apply_doors", game.get("doorsOpen", []), first or _reattach)
		_doors_revision = revision
	peers.sync(packet, player_id)
	var next_cover: String = game.myCover if game.get("myCover") is String else ""
	var leaving := _cover != "" and next_cover == ""
	if (first or _reattach or leaving or _placement_pending) and game.has("spawn") and next_cover == "":
		_spawn(own_pose if not own_pose.is_empty() else game.spawn)
	_reattach = false
	if mode == "chaos": _apply_shove(_shove.observe(packet,player_id))
	if next_cover != _cover:
		_cover = next_cover
		cover_changed.emit(_cover)
	var now := Time.get_ticks_msec()
	# Local prediction is visual. As in the JS client, correct persistent
	# divergence with the last accepted pose, not a client-derived waypoint.
	if can_move() and not own_pose.is_empty() and _player.global_position.distance_squared_to(Vector3(own_pose[0], own_pose[1], own_pose[2])) > DRIFT_LIMIT_SQ:
		if _drift_since < 0:
			_drift_since = now
		elif now - _drift_since > DRIFT_HOLD_MS:
			_spawn(own_pose, true)
	else:
		_drift_since = -1
	if game.phase == "loading" and game.has("spawn") and _ready_at >= 0 and now >= _ready_at and not pending.has(_ready_seq):
		if not own_pose.is_empty():
			_ready_at = -1
		elif _placement_ready():
			_ready_seq = command({"type":"ready"})
			_ready_at = now + 750
	_director.call("apply_snapshot", packet, player_id)


func _process(delta: float) -> void:
	super(delta)
	if can_move() and is_instance_valid(_camera):
		pose(_player, _camera)
