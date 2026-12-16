extends SceneTree
## Contract fixtures, not a substitute for two real clients.
const Director := preload("res://scenes/modes/ModeDirector.tscn")
var sent: Array = []
var errors := 0
var results: Array = []

class Fixture extends Node3D:
	var marker_directions := {"screen.305.board":Vector3.BACK}
	var markers := {"seat.305.01":Vector3.ZERO,"screen.305.board":Vector3(0,1.4,-3)}
	var navigation := {"version":"map-test"}
	var interactions := {"covers":[{"id":"locker","entry":[0,1.62,-1],"threshold":[0,0,-1]}]}

func _init() -> void:
	call_deferred("_test")

func check(ok: bool,title: String) -> void:
	if not ok:
		push_error(title)
		errors += 1

func _test() -> void:
	var world := Fixture.new()
	root.add_child(world)
	var player := CharacterBody3D.new()
	world.add_child(player)
	var eye := Camera3D.new()
	eye.position.y = 1.62
	player.add_child(eye)
	var d := Director.instantiate()
	world.add_child(d)
	d.command.connect(func(p: Dictionary) -> void: sent.append(p))
	d.finished.connect(func(value: String) -> void: results.append(value))
	await physics_frame
	d.setup("seek",world,player,eye,"ru",true)
	var game := {"phase":"prep","role":"seeker","round":1,"seconds":6,"seekInspect":true}
	var packet := {"owner":"a","players":[],"game":game,"serverTime":1100}
	d.apply_snapshot(packet,"a")
	check(d.active.shutter.visible and not d.use(),"seeker prep")
	game.phase = "round"
	d.apply_snapshot(packet,"a")
	check(not d.active.shutter.visible and d.use() and sent.back().type=="seek-inspect","explicit inspect")
	d.handle_event({"action":"seek-inspect","round":1,"found":true})
	check(d.active.notice != "","inspection ack")
	d.setup("chaos",world,player,eye,"en",true)
	game.chaosCircuit = {"kind":"toss","lap":1,"goal":[0,0,-7]}
	game.items = [{"id":"chaos-crate:blue","p":[0,0.16,-1],"state":"idle","owner":null}]
	game.team = "blue"
	d.apply_snapshot(packet,"a")
	check(d.use() and sent.back().action=="grab" and sent.back().lap==1,"grab")
	game.items[0].owner = "a"
	game.items[0].state = "held"
	d.apply_snapshot(packet,"a")
	d.active.actions[KEY_Q].pressed.emit()
	check(sent.back().action=="throw" and sent.back().velocity[2]<0,"throw")
	game.chaosCircuit.lap = 2
	game.items = []
	d.apply_snapshot(packet,"a")
	check(d.active.lease=="" and d.active.crates.size()==0 and not d.use(),"lap reset")
	game.phase = "final"
	game.winner = "red"
	d.apply_snapshot(packet,"a")
	check(results.size()==1,"chaos end")
	d.setup("operators",world,player,eye,"en",true)
	var ops := {"phase":"filming","version":1,"holder":"a","now":5300,"device":"held","recording":null,"passing":false,"takeCount":0,"clips":[],"view":null,"handoff":null}
	game.clear()
	game.merge({"phase":"round","round":4,"operators":ops,"seconds":110})
	d.apply_snapshot(packet,"a")
	d.active.actions[KEY_V].pressed.emit()
	check(sent.back().type=="operators-record","record")
	ops.recording = {"owner":"a","elapsed":2220}
	d.apply_snapshot(packet,"a")
	await process_frame
	d.active.actions[KEY_V].pressed.emit()
	check(sent.back().type=="operators-stop","stop")
	ops.phase="review"
	ops.recording = null
	ops.clips = [{"id":1,"duration":800,"score":11}]
	game.phase="final"
	game.screeningSeat="seat.305.01"
	d.apply_snapshot(packet,"a")
	check(d.active.finder.screen.visible and results.size()==1,"305 before results")
	d.active.actions[KEY_1].pressed.emit()
	check(sent.back().type=="operators-play","review command")
	ops.view = {"clip":1,"at":5000}
	d.apply_snapshot(packet,"a")
	check(sent.back().type=="operators-clip","request")
	var frames := [{"at":0,"camera":[1,1.62,1,0,0],"actors":[["b",[1,1.62,-1,0,0],[0,0]]]},
		{"at":800,"camera":[2,1.62,1,0,0],"actors":[["b",[1,1.62,-2,0,0],[0,0]]]}]
	var take := {"id":1,"version":1,"manifest":"other","duration":800,"frames":frames,"events":[]}
	var event := {"action":"operators-clip","clip":take,"round":4}
	d.handle_event(event)
	check(d.active.clip.is_empty(),"map mismatch")
	take.manifest = "map-test"
	d.handle_event(event)
	d.active.finder.play(d.active.clip,400,0.05)
	check(d.active.finder.lens.global_position.is_equal_approx(Vector3(1.5,1.62,1)) and d.active.finder.figures.has("b"),"recorded camera interpolation")
	d.active.actions[KEY_Y].pressed.emit()
	check(results.size()==2,"exit screening")
	world.queue_free()
	await process_frame
	await process_frame
	print("Mode room fixtures: ",errors," failures")
	quit(1 if errors else 0)
