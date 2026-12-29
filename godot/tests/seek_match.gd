extends "res://tests/room_boot_client.gd"
## node godot/tests/room_boot_pair.mjs seek --objective
## Ordinary opt-in Seek Search through a two-client 90-second hider win.
## No fixture clock, poses or server messages are injected.

var listened := false
var decoy := false

func _ack(packet: Dictionary) -> void:
	if packet.get("type") == "command-ack" and packet.get("accepted"):
		listened = listened or packet.get("intent") == "seek-listen"
		decoy = decoy or packet.get("intent") == "seek-decoy"

func _run() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() != 2 or args[0] != "seek" or folder.is_empty() or Room.DEFAULT != "http://127.0.0.1:4682":
		printerr("Use node godot/tests/room_boot_pair.mjs seek --objective with private loopback")
		quit(1)
		return
	mode = args[0]
	role = args[1]
	var host := role == "host"
	root.size = Vector2i(1280,720)
	var entry := load(ProjectSettings.get_setting("application/run/main_scene")) as PackedScene
	boot = entry.instantiate()
	root.add_child(boot)
	current_scene = boot
	room = boot.get_node("RoomSession") as Room
	room.message.connect(_ack)
	if not await _lobby(host) or (host and not await _click("start")) or not await _until(_grounded.bind(1),35000):
		_failed("lobby/startup")
		return
	var prep: Dictionary = room.snapshot.game
	var first: String = prep.get("role","")
	if prep.phase != "prep" or not prep.get("seekSearch") or first not in ["seeker","hider"]:
		_failed("expected W4 prep")
		return
	var seeker := first == "seeker"
	if seeker:
		for peer: Dictionary in room.snapshot.players:
			if peer.id != room.player_id and (peer.get("pose") != null or peer.has("body")):
				_failed("prep leaked pose")
				return
		if prep.get("schoolRevision") != -1 or not boot.game.director.active.shutter.visible:
			_failed("prep shutter/blank school view")
			return
	if not await _until(func() -> bool: return room.snapshot.game.phase == "round" and _ready_player(),20000):
		_failed("round controls")
		return
	var start := int(room.snapshot.serverTime)
	if seeker:
		await _tap(KEY_Q)
		if not await _until(func() -> bool: return listened and room.snapshot.game.get("seekCue") == "listening",2500):
			_failed("listen action")
			return
		if not await _until(func() -> bool: return room.snapshot.game.get("seekCue") in ["quiet","sound"],3800):
			_failed("listen resolved")
			return
		print("SEEK_CUE ", room.snapshot.game.seekCue, " authorized, no hider identity in cue")
	else:
		await _tap(KEY_R)
		if await _until(func() -> bool: return decoy and room.snapshot.game.get("seekKnockSeconds",0) > 0,1700):
			print("SEEK_DECOY accepted through R")
	if not await _until(func() -> bool: return _menu().page == "result",98000):
		_failed("natural result")
		return
	var final_state: Dictionary = room.snapshot.game
	var lived := int(room.snapshot.serverTime) - start
	if final_state.winner != "students" or final_state.get("resultReason") != "time" or final_state.caught.size() != 0 or lived < 88500:
		_failed("expected survival, winner=%s reason=%s elapsed=%d" % [final_state.winner,final_state.get("resultReason"),lived])
		return
	_mark(role + "-result")
	if host and (not await _await_marker("guest-result") or not await _click("retry")):
		_failed("retry")
		return
	if not await _until(_grounded.bind(2),35000):
		_failed("round two")
		return
	var second: Dictionary = room.snapshot.game
	if second.get("role") != ("hider" if seeker else "seeker") or second.winner != null or not second.caught.is_empty():
		_failed("roles and outcomes not reset")
		return
	_mark(role + "-rematch")
	if not await _await_marker(("guest" if host else "host") + "-rematch"):
		_failed("peer rematch")
		return
	if host:
		if not await _await_marker("left") or not await _click("back"):
			_failed("owner exit")
			return
	else:
		if not await _menu_exit():
			_failed("guest exit")
			return
		_mark("left")
	if not await _until(func() -> bool: return _menu().page == "main" and not room.synchronized() and _player() == null):
		_failed("teardown")
		return
	print("ROOM_BOOT_PASS ",role," Seek Search: ",first," → ",second.role,", hiders win by time; 0 caught, ",lived," ms, rematch=2; controls only")
	quit(0)
