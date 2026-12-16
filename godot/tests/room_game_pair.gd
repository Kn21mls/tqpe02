extends SceneTree
## Two live RoomHub sessions, each driving its own RC07 World3D, Player,
## ModeDirector and interpolated peer instances. No menu, no network mock.
## Run with the loopback RC07 LAN service; -- hunt | seek | chaos | operators.
const Room := preload("res://scripts/net/room_session.gd")
const Game := preload("res://scripts/session/game_session.gd")
const Settings := preload("res://scripts/ui/preferences.gd")
const Scene := preload("res://scenes/GameSession.tscn")
var rooms: Array[Room] = [Room.new(), Room.new()]
var games: Array[Game] = []
var mode := "hunt"
var started := false
var joined := false
var stopping := false
var reconnecting := false
var restored := false
var ready: Array[bool] = [false, false]
var before_tick := -1
var before_socket: WebSocketPeer
var before_id := ""
var last_phase := ""
var checks := PackedStringArray()


func _initialize() -> void:
	_run.call_deferred()


func _run() -> void:
	if OS.get_cmdline_user_args().size():
		mode = OS.get_cmdline_user_args()[0]
	for index in 2:
		var room := rooms[index]
		root.add_child(room)
		room.updated.connect(_updated.bind(index))
		room.failed.connect(_fail)
		room.message.connect(_message)
		room.status.connect(_status.bind(index))
		var viewport := SubViewport.new()
		viewport.own_world_3d = true
		viewport.size = Vector2i(640, 360)
		viewport.render_target_update_mode = SubViewport.UPDATE_DISABLED
		root.add_child(viewport)
		var game := Scene.instantiate() as Game
		viewport.add_child(game)
		game.ready_to_play.connect(_ready_game.bind(index))
		game.load_failed.connect(_fail)
		room.cover_changed.connect(game.set_cover)
		games.append(game)
	rooms[0].enter(mode, "", "Host", Room.DEFAULT)
	await create_timer(60.0).timeout
	_fail("session timeout at " + last_phase)


func _ready_game(index: int) -> void:
	var game := games[index]
	var room := rooms[index]
	if not is_instance_valid(game.director.active):
		_fail("missing mode director " + mode)
		return
	room.bind_game(game.world, game.player, game.player.eyes, game.director)
	game.network_movement = room.can_move()
	game.set_running(true)
	ready[index] = true


func _message(packet: Dictionary) -> void:
	if packet.type == "command-ack" and not packet.accepted:
		_fail("server rejected " + packet.intent)


func _status(info: String, index: int) -> void:
	if index != 1:
		return
	if info == "reconnecting":
		reconnecting = true
		if rooms[index].can_move() or not rooms[index].peers.actors.is_empty():
			_fail("stale remote pose or movement on disconnect")
	elif reconnecting and info == "connected":
		restored = true


func _updated(packet: Dictionary, index: int) -> void:
	if stopping:
		return
	var room := rooms[index]
	var game := games[index]
	last_phase = packet.game.phase
	if index == 0 and not joined:
		joined = true
		rooms[1].enter(mode, room.code, "Guest", Room.DEFAULT)
	if index == 0 and packet.players.size() == 2 and last_phase == "wait" and not started:
		started = true
		if room.command({"type":"start"}) < 0:
			_fail("could not start")
		return
	if last_phase not in ["loading", "prep", "round"]:
		return
	if game.world == null:
		game.start(mode, Settings.new(), true)
	if not ready[index]:
		return
	game.network_movement = room.can_move()
	if game.director.active.me != room.player_id or game.director.active.state.round != packet.game.round:
		_fail("mode director did not receive the current authority view")
		return
	var expected := 0
	for entry: Dictionary in packet.players:
		if entry.id == room.player_id:
			continue
		if entry.get("pose") != null:
			expected += 1
			if not room.peers.actors.has(entry.id):
				_fail("visible peer missing")
				return
	if room.peers.actors.size() != expected:
		_fail("peer retained after authority hid its pose")
		return
	if last_phase == "loading":
		if room.can_move():
			_fail("movement unlocked before prep")
		return
	if last_phase == "prep":
		if room.can_move() != (mode != "chaos" and packet.game.get("role") not in ["monitor","seeker"]):
			_fail("prep role gate")
			return
		if mode == "seek" and packet.game.role == "seeker" and expected != 0:
			_fail("seeker should not receive an opponent pose during prep")
			return
	if not (ready[0] and ready[1]) or index != 1 or packet.players.size() != 2:
		return
	for peer in 2:
		if not games[peer].player.is_on_floor() or rooms[peer].latency_ms < 0 or rooms[peer].snapshot.game.phase == "loading":
			return
	if before_id.is_empty():
		if rooms[0].peers.actors.is_empty() and rooms[1].peers.actors.is_empty():
			return
		checks.append("two_grounded_players")
		checks.append("filtered_roles_and_peers")
		before_tick = int(packet.tick)
		before_socket = room.socket
		before_id = room.player_id
		room.socket.close(1000, "local connection interruption")
	elif restored and room.socket != before_socket and room.player_id == before_id and int(packet.tick) > before_tick:
		checks.append("fresh_reconnect")
		stopping = true
		_finish.call_deferred(0)


func _fail(reason: String) -> void:
	if stopping:
		return
	stopping = true
	printerr("ROOM_GAME_PAIR_FAIL ", mode, " ", reason)
	_finish.call_deferred(1)


func _finish(result: int) -> void:
	for index in 2:
		rooms[index].leave()
		games[index].queue_free()
	await process_frame
	await process_frame
	for room in rooms:
		if room.synchronized() or room.peers != null or not room.pending.is_empty() or not room.snapshot.is_empty():
			printerr("ROOM_GAME_PAIR_FAIL session not cleaned up")
			quit(1)
			return
	if result == 0:
		print("ROOM_GAME_PAIR_PASS ", mode, " phase=", last_phase, " checks=", checks)
	quit(result)
