extends RefCounted
## The room authorizes both the fall and the stand. Presentation never drives
## the pose stream, and a retry or old snapshot cannot start a second fall.
const Transport := preload("res://scripts/net/room_transport.gd")
const DOWN_FLAG := 4
const DISALLOWED_FLAGS := 2 | DOWN_FLAG
const REACH := 1.45
const GET_UP_MS := 1200
var fallen: Dictionary = {}
var _round := -1
var _seen := -1.0
var _server_time := -1.0
var _carried := false


func reset(round_number := -1) -> void:
	fallen.clear()
	_round = round_number
	_seen = -1.0
	_server_time = -1.0
	_carried = false


func can_rise() -> bool:
	return not _carried and not fallen.is_empty() and _server_time >= fallen.at + GET_UP_MS


func observe(view: Dictionary, own_id: String) -> Dictionary:
	var game: Dictionary = view.game
	if int(game.round) != _round: reset(int(game.round))
	_server_time = float(view.serverTime)
	if game.phase != "round":
		if fallen.is_empty(): return {}
		fallen.clear()
		_carried = false
		return {"action":"clear"}
	var shove: Variant = game.get("myShove")
	if shove is Dictionary:
		var adopted := _adopt(shove)
		var carried: bool = game.get("carriedBy") is String
		if not fallen.is_empty() and shove.get("at") == fallen.at and (carried or _carried):
			var feet := _vector(shove.get("feet"),1000.0)
			if feet.is_finite():
				var moved: bool = feet != fallen.feet or carried != _carried
				fallen.feet = feet
				_carried = carried
				if not adopted.is_empty():
					adopted.carried = carried
				elif moved:
					return {"action":"follow","feet":feet,"carried":carried}
		return adopted
	if shove != null or fallen.is_empty() or _server_time <= fallen.at or game.get("carriedBy") is String: return {}
	_carried = false
	for entry: Dictionary in view.players:
		if entry.id == own_id and not (int(entry.get("body",0)) & DOWN_FLAG):
			return _rise(entry.get("pose"))
	return {}


func event(packet: Dictionary, own_id: String, current_round: int) -> Dictionary:
	if _round != current_round or packet.get("from") != own_id: return {}
	if packet.get("action") == "fall" and packet.get("cause") == "shove": return _adopt(packet)
	if packet.get("action") == "stand": return _rise(packet.get("pose"))
	return {}


func _adopt(data: Dictionary) -> Dictionary:
	var at: Variant = data.get("at")
	var feet := _vector(data.get("feet"),1000.0)
	var impulse := _vector(data.get("impulse"),10.0)
	var yaw: Variant = data.get("yaw")
	if not _number(at) or at < 0.0 or at <= _seen or not _number(yaw) or absf(yaw) > TAU \
			or not feet.is_finite() or not impulse.is_finite() or impulse.length_squared() > 100.0:
		return {}
	_seen = float(at)
	_carried = false
	fallen = {"at":_seen,"feet":feet,"yaw":float(yaw),"impulse":impulse}
	return {"action":"fall","feet":feet,"yaw":float(yaw),"impulse":impulse}


func _rise(pose: Variant) -> Dictionary:
	if _carried or fallen.is_empty() or not Transport.valid_pose(pose): return {}
	fallen.clear()
	return {"action":"stand","pose":pose}


static func aimed_target(view: Dictionary, own_id: String, feet: Vector3, yaw: float, clear: Callable) -> String:
	var game: Dictionary = view.game
	var targets: Variant = game.get("shoveTargets")
	if view.get("mode") != "chaos" or game.phase != "round" or game.get("shoveAvailable") != true \
			or not targets is Array or targets.is_empty() or not feet.is_finite() or not is_finite(yaw):
		return ""
	var team := ""
	for entry: Dictionary in view.players:
		if entry.id == own_id:
			if int(entry.get("body",0)) & DISALLOWED_FLAGS: return ""
			team = str(entry.get("team",""))
			break
	if team not in ["red","blue"]: return ""
	var forward := Vector2(-sin(yaw),-cos(yaw))
	var choice := ""
	var score := -INF
	for peer: Dictionary in view.players:
		var other_team: String = str(peer.get("team",""))
		if peer.id == own_id or other_team == team or other_team not in ["red","blue"] or peer.id not in targets \
				or int(peer.get("body",0)) & DISALLOWED_FLAGS or not Transport.valid_pose(peer.get("pose")):
			continue
		var point := Vector3(peer.pose[0],peer.pose[1],peer.pose[2])
		var offset := Vector2(point.x-feet.x,point.z-feet.z)
		var distance := offset.length()
		if distance < 0.25 or distance > REACH or absf(point.y-feet.y) > 0.55: continue
		var dot := forward.dot(offset) / distance
		var rank := dot + 0.03 * (1.0 - distance)
		if dot < 0.5 or rank <= score or not clear.call(feet,point): continue
		choice = peer.id
		score = rank
	return choice


static func _number(value: Variant) -> bool:
	return (value is int or value is float) and is_finite(value)


static func _vector(value: Variant, limit: float) -> Vector3:
	if not value is Array or value.size() != 3: return Vector3.INF
	for axis: Variant in value:
		if not _number(axis) or absf(axis) > limit: return Vector3.INF
	return Vector3(value[0],value[1],value[2])
