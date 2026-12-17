extends SceneTree
## No live rooms or credentials: validate the admission routing before a
## ticket is sent. A real Worker pair is exercised separately by the Boot harness.
const Transport := preload("res://scripts/net/room_transport.gd")
const SITE := "https://nisfiles.vercel.app"
const WORKER := "wss://nis-files-rooms.nis-files-game.workers.dev/socket"
const LOCAL := "http://127.0.0.1:4691"
const CODE := "04CA089DEF"
var checks := 0
var misses := 0


func _initialize() -> void:
	_test.call_deferred()


func _check(value: bool, label: String) -> void:
	checks += 1
	if not value:
		misses += 1
		printerr(label)


func _test() -> void:
	var lan := Transport.approved_service(LOCAL, {"kind":"lan", "socketURL":"ws://127.0.0.1:4691/api/lan/socket"})
	_check(not lan.is_empty() and lan.capabilities == LOCAL + "/api/lan/rooms?capabilities=1", "LAN capabilities")
	_check(Transport.routed_socket(lan, CODE) == lan.socketURL, "LAN keeps code in admission only")
	_check(Transport.approved_service(LOCAL, {"kind":"lan", "socketURL":"ws://127.0.0.1:4692/api/lan/socket"}).is_empty(), "LAN origin match")
	_check(Transport.capability_error({"mapVersion":Transport.VERSION}, false, CODE, "hunt") == "", "LAN exact pin")

	var config := {"kind":"online", "socketURL":WORKER, "listingURL":"/rooms"}
	var online := Transport.approved_service(SITE, config)
	_check(not online.is_empty() and online.capabilities == Transport.WORKER_ORIGIN + "/rooms?capabilities=1", "Official Worker allowlist")
	_check(Transport.routed_socket(online, "") == WORKER + "?mapVersion=" + Transport.VERSION, "Worker allocates private exact-version room")
	_check(Transport.routed_socket(online, CODE) == WORKER + "?mapVersion=" + Transport.VERSION + "&room=" + CODE, "Join/reconnect URL keeps room identity")
	_check(Transport.approved_service("https://example.org", config).is_empty(), "Preview origin unauthorized")
	config.godotSocketURL = "wss://nis-files-rooms-rc07.nis-files-game.workers.dev/socket"
	var separated := Transport.approved_service(SITE, config)
	_check(not separated.is_empty() and separated.capabilities.begins_with(Transport.GODOT_WORKER_ORIGIN + "/"), "New Godot service opt-in")
	config.godotSocketURL = "wss://unapproved.example.org/socket"
	_check(Transport.approved_service(SITE, config).is_empty(), "Reject unapproved Godot service override")
	config.erase("godotSocketURL")
	for invalid in [WORKER + "?room=" + CODE, WORKER + "/", WORKER.replace("wss://", "ws://"), WORKER.replace("/socket", ".example.org/socket")]:
		config.socketURL = invalid
		_check(Transport.approved_service(SITE, config).is_empty(), "Invalid public endpoint: " + invalid)
	config.socketURL = "ws://127.0.0.1:4692/socket"
	_check(Transport.approved_service(SITE, config).is_empty(), "No public loopback requests")
	var dev := Transport.approved_service(LOCAL, config)
	_check(not dev.is_empty() and dev.capabilities == "http://127.0.0.1:4692/rooms?capabilities=1", "Two-port loopback dev matches real Worker")
	config.listingURL = "https://example.org/rooms"
	_check(Transport.approved_service(LOCAL, config).is_empty(), "Cross-origin capabilities override rejected")

	var old := {"operators":1}
	var available := {"operators":1, "mapVersion":"legacy", "mapVersions":["legacy",Transport.VERSION]}
	_check(Transport.capability_error(old, true, "", "hunt") == "room-service-version", "Older deployed Worker fails closed")
	_check(Transport.capability_error(available, true, "", "operators") == "", "Explicit pin overrides legacy default")
	for rejected_map in [null, "legacy"]:
		available.roomMapVersion = rejected_map
		var reason := "room-unavailable" if rejected_map == null else "room-version"
		_check(Transport.capability_error(available, true, CODE, "hunt") == reason, "Never enter other or unallocated maps")
	available.roomMapVersion = Transport.VERSION
	_check(Transport.capability_error(available, true, CODE, "hunt") == "", "Correct allocated room pin")

	_check(Transport.valid_room_code(CODE), "Room code canonical hex")
	for code in ["+4CA089DEF", "-4CA089DEF", "0xCA089DEF", "04CA089DE "]:
		_check(not Transport.valid_room_code(code), "Reject non-server code: " + code)

	print("ROOM_ENDPOINT_CHECK ", checks - misses, "/", checks)
	quit(0 if misses == 0 else 1)
