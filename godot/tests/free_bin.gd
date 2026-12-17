extends SceneTree

const GameScene := preload("res://scenes/GameSession.tscn")
const Session := preload("res://scripts/session/game_session.gd")
const Settings := preload("res://scripts/ui/preferences.gd")
const Waste := preload("res://scripts/session/local_bin.gd")
var _fails := 0
var _loaded := false

func _initialize() -> void:
	_run.call_deferred()

func _check(condition: bool, note: String) -> void:
	print("PASS " if condition else "FAIL ",note)
	if not condition: _fails += 1

func _wait_ticks(ticks: int) -> void:
	for i in ticks: await physics_frame

func _run() -> void:
	var session := GameScene.instantiate() as Session
	root.add_child(session)
	session.ready_to_play.connect(func() -> void: _loaded = true)
	session.start("free",Settings.new(),false)
	var stop := Time.get_ticks_msec() + 30000
	while not _loaded and Time.get_ticks_msec() < stop: await process_frame
	var bin := session.world.get_node_or_null("FreeWasteBin") as Waste if _loaded else null
	_check(is_instance_valid(bin),"the real Free map placed the bin on a clear floor at the entry")
	if not is_instance_valid(bin):
		quit(1)
		return
	session.set_running(true)
	session.player.enabled = false
	var eye := session.player.eyes.global_position
	var heading := (bin.global_position-eye)*Vector3(1,0,1)
	heading = heading.normalized()
	print("Real bin ",bin.global_position," from ",eye)
	_check(absf(Vector2(eye.x-bin.position.x,eye.z-bin.position.z).length()-2.8) < .1,
		"the fixture is beside the starting route, not in a different school zone")
	_check(Waste.entered(Vector3(0,.6,0),Vector3(0,.4,0))
		and not Waste.entered(Vector3(.2,.6,0),Vector3(.2,.4,0))
		and not Waste.entered(Vector3(0,.4,0),Vector3(0,.6,0)), "only downward entry into the physical aperture qualifies")
	var path := "user://nis-test-bin-%d.cfg" % Time.get_ticks_usec()
	bin.configure_storage(path)
	session.items.selected = "paper"
	var drop := bin.global_position+Vector3.UP*1.62-heading*.38
	var dropped := session.items.throw_ordinary(drop,heading,true)
	await _wait_ticks(75)
	_check(dropped and bin.count==0,"dropping a paper ball through the opening is not a throw")
	for distance: float in [2.4,2.32,2.48,2.24,2.56,2.16,2.64]:
		var origin := bin.global_position+Vector3.UP*1.62-heading*distance
		if not session.items.throw_ordinary(origin,heading): continue
		await _wait_ticks(66)
		if bin.count > 0: break
	_check(bin.count==1,"paper physically entered and scored from the ordinary throw path")
	await _wait_ticks(80)
	_check(bin.count==1,"the same body does not score again while settling")
	var saved := ConfigFile.new()
	_check(saved.load(path)==OK and saved.get_value("free","bin",0)==1,"record is saved on this client")
	DirAccess.remove_absolute(ProjectSettings.globalize_path(path))
	session.queue_free()
	await process_frame
	quit(0 if _fails==0 else 1)
