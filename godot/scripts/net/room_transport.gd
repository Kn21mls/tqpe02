extends Node
## v1 JSON only. Never persist or log admission tickets.
signal updated(snapshot: Dictionary)
signal message(packet: Dictionary)
signal status(info: String)
signal failed(reason: String)
const VERSION := "93dc77f6a176cd26f91ac7544fde2fa4b365791fca557e3a5283ac6f12d108d6"
const DEFAULT := "http://127.0.0.1:4682"
const MODES := ["hunt","seek","chaos","operators"]
const WORKER_ORIGIN := "https://nis-files-rooms.nis-files-game.workers.dev"
const GODOT_WORKER_ORIGIN := "https://nis-files-rooms-rc07.nis-files-game.workers.dev"
const SITE_ORIGINS := ["https://nisfiles.vercel.app", "https://tqpe02.vercel.app"]
var base := DEFAULT
var socket: WebSocketPeer
var code := ""
var player_id := ""
var mode := ""
var ticket := ""
var snapshot: Dictionary = {}
var sequence := 0
var pending: Dictionary = {}
var _name := ""
var _sent := false
var _config: Dictionary = {}
var _attempt := 0
var _retry_at := 0
var _opened := 0
var _last_tick := -1
var _generation := 0
var _deadline := 0
var _use_acks := false
var _pose_at := 0
var _welcomed := false
var _ping_at := 0
var _last_snapshot := 0
var _last_pose: Array = []
var _pose_refresh := 0
var latency_ms := -1

func synchronized() -> bool:
	return _welcomed and _last_tick >= 0 and socket != null and socket.get_ready_state() == WebSocketPeer.STATE_OPEN


func _ready() -> void:
	if OS.has_feature("web"):
		base = str(JavaScriptBridge.eval("location.origin"))

func enter(selected: String, invite: String, nickname: String, origin: String) -> void:
	leave()
	mode = selected
	code = invite.strip_edges().to_upper()
	_name = nickname.strip_edges().left(20)
	if not selected in MODES or (not code.is_empty() and not valid_room_code(code)):
		failed.emit("room-unavailable")
		return
	if not OS.has_feature("web"):
		base = origin.strip_edges().trim_suffix("/")
	if not (base.begins_with("http://") or base.begins_with("https://")) or "@" in base or "/" in base.split("://")[-1]:
		failed.emit("address")
		return
	var generation := _generation
	status.emit("connecting")
	var config := await _request(base + "/room-service.json")
	if generation != _generation: return
	if config.is_empty():
		failed.emit("unreachable")
		return
	if config.get("protocol") != 1 or not config.get("modes") is Array:
		failed.emit("room-mode")
		return
	var service := approved_service(base, config)
	if service.is_empty():
		failed.emit("address")
		return
	var online: bool = service.online
	if code.is_empty() and not selected in config.modes and not (online and selected == "operators"):
		failed.emit("room-mode")
		return
	var caps_url: String = service.capabilities
	if online and not code.is_empty(): caps_url += "&room=" + code
	var caps := await _request(caps_url)
	if generation != _generation: return
	var refusal := capability_error(caps, online, code, selected)
	if refusal != "":
		failed.emit(refusal)
		return
	_config = service
	if not online and config.get("zoneRevision") is String: _config.zoneRevision = config.zoneRevision
	_open()


static func approved_service(site: String, config: Dictionary) -> Dictionary:
	var expected := site.replace("https://", "wss://").replace("http://", "ws://") + "/api/lan/socket"
	if config.get("kind") == "lan" and config.get("socketURL") == expected:
		return {"online":false, "socketURL":expected, "capabilities":site + "/api/lan/rooms?capabilities=1"}
	if config.get("kind") != "online" or config.get("listingURL") != "/rooms":
		return {}
	# The site may opt in the Godot build to the separately deployed RC07
	# authority without changing the legacy socket used by old room links.
	var actual: Variant = config.get("godotSocketURL", config.get("socketURL"))
	if not actual is String: return {}
	# Never send private room state/tickets to a host selected by an invite
	# or by arbitrary config. Only the shipped production Worker and an
	# explicit numeric-loopback development pair can use cross-origin WSS/WS.
	for origin: String in [WORKER_ORIGIN, GODOT_WORKER_ORIGIN]:
		var wss := origin.replace("https://", "wss://") + "/socket"
		if site in SITE_ORIGINS and actual == wss:
			return {"online":true, "socketURL":wss, "capabilities":origin + "/rooms?capabilities=1"}
	var local := RegEx.create_from_string("^http://127[.]0[.]0[.]1:[0-9]{1,5}$")
	var socket_pattern := RegEx.create_from_string("^ws://127[.]0[.]0[.]1:[0-9]{1,5}/socket$")
	if local.search(site) and socket_pattern.search(actual):
		return {"online":true, "socketURL":actual,
			"capabilities":actual.trim_suffix("/socket").replace("ws://", "http://") + "/rooms?capabilities=1"}
	return {}


static func capability_error(caps: Dictionary, online: bool, invite: String, selected: String) -> String:
	if caps.is_empty(): return "unreachable"
	if not online:
		return "" if caps.get("mapVersion") == VERSION else "room-version"
	# The Worker's default remains the Three.js map. Never infer support
	# from that default, or from the Operators capability alone.
	if not caps.get("mapVersions") is Array or not VERSION in caps.mapVersions:
		return "room-service-version"
	if invite != "":
		if caps.get("roomMapVersion") == null: return "room-unavailable"
		if caps.roomMapVersion != VERSION: return "room-version"
	elif selected == "operators" and caps.get("operators") != 1:
		return "room-mode"
	return ""


static func routed_socket(service: Dictionary, invite: String) -> String:
	var url: String = service.socketURL
	if not service.online: return url
	url += "?mapVersion=" + VERSION
	if not invite.is_empty(): url += "&room=" + invite.uri_encode()
	return url


static func valid_room_code(value: String) -> bool:
	if value.length() != 10: return false
	for ch in value:
		if not ch in "0123456789ABCDEF": return false
	return true


func _request(url: String) -> Dictionary:
	var req := HTTPRequest.new()
	req.timeout = 6.0
	req.body_size_limit = 16384
	req.max_redirects = 0
	add_child(req)
	var data: Dictionary = {}
	var headers := PackedStringArray()
	if not OS.has_feature("web") and not url.begins_with(base + "/"):
		headers.append("Origin: " + base)
	if req.request(url, headers) == OK:
		var response: Array = await req.request_completed
		if response[0]==HTTPRequest.RESULT_SUCCESS and response[1]==200:
			var decoded: Variant = JSON.parse_string((response[3] as PackedByteArray).get_string_from_utf8())
			if decoded is Dictionary:
				data = decoded
	req.queue_free()
	return data

func admission() -> Dictionary:
	var packet := {"type":"enter","version":VERSION,"mode":mode,"name":_name,
		"commandAcks":true,"ownerEpoch":true,"panelRepair":true,"huntLid":true,"huntTasks":true,
		"huntSteps":true,"huntSync":true,"chaosDelivery":true,"chaosCircuit":true,"seekTools":true,
		"seekSearch":true,"operatorsAssignment":true,"public":false}
	if _config.has("zoneRevision"): packet.zoneRevision = _config.zoneRevision
	if code!="": packet.code = code
	if ticket!="": packet.ticket = ticket
	return packet

func _open() -> void:
	_opened = Time.get_ticks_msec()
	_welcomed = false
	_last_tick = -1
	_last_pose.clear()
	_pose_at = 0
	_sent = false
	_retry_at = 0
	socket = WebSocketPeer.new()
	socket.inbound_buffer_size = 524288
	socket.max_queued_packets = 128
	if not OS.has_feature("web"):
		socket.handshake_headers = PackedStringArray(["Origin: "+base])
	if socket.connect_to_url(routed_socket(_config, code))!=OK:
		_disconnect()

func _send(packet: Dictionary) -> bool:
	if not socket or socket.get_ready_state()!=WebSocketPeer.STATE_OPEN or socket.get_current_outbound_buffered_amount() >= 8192: return false
	var text := JSON.stringify(packet)
	return text.to_utf8_buffer().size()<=1024 and socket.send_text(text)==OK

func command(data: Dictionary) -> int:
	if not synchronized() or pending.size() >= 64 or not data.has("type") or data.type in ["pose","enter","leave","ping"]:
		return -1
	var packet := data.duplicate(true)
	sequence += 1
	packet.round = int(snapshot.game.get("round",0))
	packet.ownerEpoch = int(snapshot.get("ownerEpoch",0))
	if _use_acks: packet.seq = sequence
	if not _send(packet): return -1
	if _use_acks:
		pending[sequence] = {"packet":packet,"sent":Time.get_ticks_msec(),"tries":1}
	return sequence

func pose(player: CharacterBody3D, camera: Camera3D) -> void:
	var now := Time.get_ticks_msec()
	if now<_pose_at or not synchronized(): return
	_pose_at = now+50
	var p := player.global_position
	if not p.is_finite(): return
	var yaw := wrapf(player.rotation.y, -PI, PI)
	var pitch := clampf(camera.rotation.x, -1.57, 1.57) if mode == "operators" else 0.0
	if not is_finite(yaw) or not is_finite(pitch): return
	var body := int(player.get("crouched")) + 2 * int(not player.is_on_floor())
	var values := [snappedf(p.x, 0.001), snappedf(p.y, 0.001), snappedf(p.z, 0.001), snappedf(yaw, 0.001)]
	var sample := [values, body, snappedf(pitch, 0.001)]
	if now < _pose_refresh and sample == _last_pose: return
	var packet := {"type":"pose", "pose":values, "body":body}
	if mode == "operators": packet.pitch = sample[2]
	if _send(packet):
		_last_pose = sample
		_pose_refresh = now + (250 if mode == "operators" else 1000)

func _read(packet: Dictionary) -> void:
	match packet.get("type",""):
		"welcome":
			if packet.get("mode") not in MODES or ((code.is_empty() or not player_id.is_empty()) and packet.mode != mode) or not packet.get("id") is String or not packet.get("ticket") is String or not packet.get("code") is String:
				_fail("room-mode")
				return
			if _welcomed or packet.id.is_empty() or packet.ticket.is_empty() or not valid_room_code(packet.code) or (code != "" and code != packet.code) or (player_id != "" and player_id != packet.id):
				_fail("room-unavailable")
				return
			_welcomed = true
			_ping_at = Time.get_ticks_msec()
			_last_snapshot = _ping_at
			ticket = packet.ticket
			code = packet.code
			mode = packet.mode
			player_id = packet.id
			_use_acks = packet.get("commandAcks",false)
		"pong":
			if _welcomed and _number(packet.get("time")):
				latency_ms = maxi(0, Time.get_ticks_msec() - int(packet.time))
		"snapshot":
			if not _welcomed or packet.get("mode")!=mode or not packet.get("players") is Array or not packet.get("game") is Dictionary: return
			if not _valid_view(packet): return
			var tick := int(packet.tick)
			if tick <= _last_tick: return
			var first := _last_tick < 0
			_last_tick = tick
			_last_snapshot = Time.get_ticks_msec()
			_deadline = 0
			_attempt = 0
			snapshot = packet
			for key in pending.keys():
				if not _use_acks or pending[key].packet.round != packet.game.round:
					pending.erase(key)
			if first:
				status.emit("connected")
				if not synchronized(): return
			updated.emit(packet)
		"command-ack":
			if not _welcomed or not _number(packet.get("seq")) or not packet.get("accepted") is bool: return
			var key := int(packet.seq)
			if not pending.has(key) or packet.get("round") != pending[key].packet.round: return
			packet.intent = pending[key].packet.type
			pending.erase(key)
			message.emit(packet)
		"error":
			if packet.get("error")=="room-action":
				message.emit(packet)
			else:
				_fail(str(packet.get("error","unreachable")))
		"event":
			if synchronized() and packet.get("round", snapshot.game.round) == snapshot.game.round and packet.get("action") is String:
				message.emit(packet)

static func _number(value: Variant) -> bool:
	return (value is int or value is float) and is_finite(value)

func _valid_view(packet: Dictionary) -> bool:
	var game: Dictionary = packet.game
	if packet.players.size() > 12 or game.get("phase") not in ["wait", "loading", "prep", "round", "final"]: return false
	for value in [packet.get("tick"), packet.get("serverTime"), packet.get("ownerEpoch"), game.get("round")]:
		if not _number(value) or value < 0 or floorf(value) != value: return false
	if not game.get("doorsOpen", []) is Array or not game.get("caught", []) is Array or not game.get("busyCovers", []) is Array: return false
	# RoomHub masks the school view for Seek watchers and seeker prep. Its
	# reserved -1 is a deliberate blank view, not an out-of-order snapshot.
	var revision: Variant = game.get("schoolRevision", 0)
	if not _number(revision) or floorf(revision) != revision: return false
	if revision < 0 and not (mode == "seek" and revision == -1 and game.get("doorsOpen") == []): return false
	if game.has("spawn") and not valid_pose(game.spawn): return false
	var ids := {}
	for entry in packet.players:
		if not entry is Dictionary or not entry.get("id") is String or ids.has(entry.id): return false
		ids[entry.id] = true
		if entry.get("pose") != null and not valid_pose(entry.pose): return false
		if entry.has("body") and (not _number(entry.body) or entry.body < 0 or entry.body > 11): return false
	return ids.has(player_id)

static func valid_pose(value: Variant) -> bool:
	if not value is Array or value.size()!=4: return false
	for coord in value:
		if not (coord is float or coord is int) or not is_finite(coord) or absf(coord)>1000.0: return false
	return true

func _process(_dt: float) -> void:
	var now := Time.get_ticks_msec()
	if _deadline and now >= _deadline:
		_fail("unreachable")
		return
	if _retry_at and now>=_retry_at: _open()
	if not socket: return
	socket.poll()
	var state := socket.get_ready_state()
	if state == WebSocketPeer.STATE_OPEN:
		if not _sent:
			_sent = _send(admission())
		while socket and socket.get_available_packet_count()>0:
			var bytes := socket.get_packet()
			if not socket.was_string_packet() or bytes.size()>262144: continue
			var decoded: Variant = JSON.parse_string(bytes.get_string_from_utf8())
			if decoded is Dictionary: _read(decoded)
		if not socket: return
		if (not _welcomed and now - _opened > 8000) or (_welcomed and now - _last_snapshot > 8000):
			_disconnect()
			return
		if not synchronized(): return
		if now >= _ping_at:
			_send({"type":"ping", "time":now})
			_ping_at = now + 1800
		for key in pending.keys():
			var item: Dictionary = pending[key]
			if now-item.sent<750: continue
			if item.tries>=3 or item.packet.round!=snapshot.game.get("round",0):
				pending.erase(key)
			elif _send(item.packet):
				item.tries += 1
				item.sent = now
	elif state == WebSocketPeer.STATE_CLOSED and socket.get_close_code() == 4001:
		_fail("room-disconnected")
	elif state == WebSocketPeer.STATE_CLOSED or now - _opened > 8000:
		_disconnect()

func _disconnect() -> void:
	if socket and socket.get_ready_state() != WebSocketPeer.STATE_CLOSED:
		socket.close()
	socket = null
	_welcomed = false
	_last_tick = -1
	latency_ms = -1
	# Holds expire on detach. Never replay a start with an old owner epoch.
	for key in pending.keys():
		if pending[key].packet.type != "ready":
			pending.erase(key)
	var now := Time.get_ticks_msec()
	if not _deadline: _deadline = now+18000
	if ticket.is_empty() or now>=_deadline:
		_fail("unreachable")
		return
	_attempt += 1
	_retry_at = now+mini(2400,300*_attempt)
	status.emit("reconnecting")

func _fail(reason: String) -> void:
	leave()
	failed.emit(reason)

func leave() -> void:
	_generation += 1
	if socket:
		if _welcomed: _send({"type":"leave"})
		socket.close()
		socket = null
	_sent = false
	_welcomed = false
	_use_acks = false
	latency_ms = -1
	_last_pose.clear()
	_config.clear()
	_deadline = 0
	_retry_at = 0
	_attempt = 0
	_last_tick = -1
	sequence = 0
	pending.clear()
	ticket = ""
	player_id = ""
	code = ""
	snapshot = {}
