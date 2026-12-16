extends SceneTree
## Actual RoomHub, two independent WebSocketPeer objects. Not rendered play.
const Room := preload("res://scripts/net/room_transport.gd")
var host := Room.new()
var guest := Room.new()
var selected := "chaos"
var began := false
var resume := ""
var ready_round := {}
var passed := false
var initial_socket: WebSocketPeer
var interrupted := false
var resumed := false
var last_tick := -1

func _init() -> void:
	run.call_deferred()

func run() -> void:
	if OS.get_cmdline_user_args().size(): selected = OS.get_cmdline_user_args()[0]
	for room in [host,guest]:
		root.add_child(room)
		room.failed.connect(fail)
		room.updated.connect(on_view.bind(room))
		room.message.connect(func(data: Dictionary) -> void:
			if data.get("type")=="command-ack" and not data.accepted: fail("server rejected "+str(data.intent)))
	guest.status.connect(func(state: String) -> void:
		if state == "reconnecting": interrupted = true
		elif interrupted and state == "connected": resumed = true)
	host.enter(selected,"","Host",Room.DEFAULT)
	await create_timer(35.0).timeout
	if not passed: fail("timeout")

func on_view(packet: Dictionary, room: Node) -> void:
	if passed: return
	if room==host and not began:
		began = true
		guest.enter(selected,host.code,"Guest",Room.DEFAULT)
	var state: Dictionary = packet.game
	var phase: String = state.phase
	if room==host and packet.players.size()==2 and phase=="wait" and not ready_round.has("start"):
		ready_round.start = host.command({"type":"start"})
	elif phase=="loading" and not ready_round.has(room):
		ready_round[room] = room.command({"type":"ready"})
	elif phase in ["round","prep"] and packet.players.size()==2:
		if not state.get("spawn") is Array:
			fail("missing spawn")
			return
		ready_round[room.player_id] = true
		if room==guest and resume=="" and ready_round.has(host.player_id):
			resume = guest.player_id
			last_tick = int(packet.tick)
			initial_socket = guest.socket
			guest.socket.close(1000,"test interruption")
		elif room==guest and resumed and guest.socket != initial_socket and guest.player_id==resume and guest.synchronized() and int(packet.tick) > last_tick:
			passed = true
			print("ROOM_PAIR_PASS ",selected," phase=",phase," round=",state.round," ticket restored")
			finish.call_deferred(0)

func fail(reason: String) -> void:
	printerr("ROOM_PAIR_FAIL ",selected," ",reason)
	finish.call_deferred(1)

func finish(code: int) -> void:
	host.leave()
	guest.leave()
	quit(code)
