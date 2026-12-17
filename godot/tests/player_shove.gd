extends SceneTree
const Shove := preload("res://scripts/net/player_shove.gd")
const Room := preload("res://scripts/net/room_session.gd")
const Base := preload("res://scripts/net/room_transport.gd")
var failures := 0


func check(condition: bool, label: String) -> void:
	if condition: return
	failures += 1
	printerr("PLAYER_SHOVE_FAIL ",label)


func _initialize() -> void:
	var state := Shove.new()
	var room := Room.new()
	room.mode = "seek" # joining by code can still resolve to Chaos
	check(room.admission().get("shove") == true and room.admission().get("bodyCarry",false) == Room.CARRY_ENABLED,"full client only advertises implemented feature")
	room.free()
	var base := Base.new()
	base.mode = "chaos"
	check(not base.admission().has("shove"),"bare/fallback transport never opts in")
	base.free()
	var view := {"mode":"chaos","serverTime":1000,"game":{"phase":"round","round":1,"shoveAvailable":true,
		"shoveTargets":["enemy","ally","air","too_near","behind","upstairs","outside"]},
		"players":[{"id":"me","team":"blue","body":0,"pose":[0.0,0.0,0.0,0.0]},
			{"id":"ally","team":"blue","pose":[0.0,0.0,-1.0,0.0]},
			{"id":"enemy","team":"red","pose":[0.0,0.0,-1.25,0.0]},
			{"id":"air","team":"red","body":2,"pose":[0.0,0.0,-1.0,0.0]},
			{"id":"too_near","team":"red","pose":[0.0,0.0,-0.14,0.0]},
			{"id":"behind","team":"red","pose":[0.0,0.0,1.0,0.0]},
			{"id":"outside","team":"red","pose":[0.0,0.0,-1.50,0.0]},
			{"id":"upstairs","team":"red","pose":[0.0,0.9,-1.0,0.0]},
			{"id":"omitted","team":"red","pose":[0.0,0.0,-0.9,0.0]}]}
	var clear := func(_a: Vector3,_b: Vector3) -> bool: return true
	var blocked := func(_a: Vector3,_b: Vector3) -> bool: return false
	check(Shove.aimed_target(view,"me",Vector3.ZERO,0.0,clear) == "enemy","only visible server-listed opponent is offered")
	check(Shove.aimed_target(view,"me",Vector3.ZERO,0.0,blocked).is_empty(),"wall blocks hint")
	check(Shove.aimed_target(view,"me",Vector3.ZERO,PI,clear) == "behind","facing is respected")
	view.mode = "seek"
	check(Shove.aimed_target(view,"me",Vector3.ZERO,0.0,clear).is_empty(),"no shove in other mode")
	view.mode = "chaos"
	state.observe(view,"me")
	var event := {"type":"event","action":"fall","cause":"shove","at":1050,"feet":[0.0,0.0,0.0],"yaw":0.0,
		"impulse":[0.1,0.52,1.4],"from":"me"}
	var malformed := event.duplicate(true)
	malformed.impulse[0] = INF
	check(state.event(malformed,"me",1).is_empty(),"reject malformed authority data")
	check(state.event(event,"ally",1).is_empty(),"never adopt another player's fall")
	check(state.event(event,"me",0).is_empty(),"never adopt another round")
	check(state.event(event,"me",1).get("action") == "fall","accept server fall event")
	check(state.observe(view,"me").is_empty() and not state.can_rise(),"old snapshot cannot cancel fall")
	view.game.myShove = event.duplicate(true)
	view.players[0].body = 4
	view.serverTime = 2149
	check(state.observe(view,"me").is_empty() and not state.can_rise(),"exact duplicate cannot replay effect or stand early")
	view.serverTime = 2250
	check(state.observe(view,"me").is_empty() and state.can_rise(),"stand is now requestable but not locally completed")
	view.game.erase("myShove")
	check(state.observe(view,"me").is_empty(),"fall bit rejects contradictory stand")
	view.players[0].body = 0
	check(state.observe(view,"me").get("action") == "stand","accepted standing pose reconciles missed event")
	check(state.event(event,"me",1).is_empty(),"late fall never replays")
	state.reset()
	view.game.myShove = event
	check(state.observe(view,"me").get("action") == "fall","reattached mid-fall adopts private state without event")
	check(state.event({"action":"stand","from":"me","pose":[0.1,0.0,0.0,0.0]},"me",1).get("action") == "stand","accepted stand event clears gate")
	check(state.event(event,"me",1).is_empty(),"duplicate arrival after standing ignored")
	if failures == 0: print("PLAYER_SHOVE_PASS targeting, duplicate event, stale view, recovery, reconnect, opt-in")
	quit(0 if failures == 0 else 1)
