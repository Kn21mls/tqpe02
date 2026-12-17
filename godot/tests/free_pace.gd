extends SceneTree

const Scene := preload("res://scenes/actors/Player.tscn")
const Player := preload("res://scripts/actors/player.gd")
var _failures := 0

func _initialize() -> void:
	_run.call_deferred()

func _ticks(count: int) -> void:
	for i in count: await physics_frame

func _check(pass_: bool, name_: String) -> void:
	print("PASS " if pass_ else "FAIL ",name_)
	if not pass_: _failures += 1

func _pace(actor: Player, direction: Vector2, run := false, low := false) -> float:
	actor.spawn(Vector3.ZERO,0.0)
	actor.axis = direction
	actor.touch_run = run
	actor.touch_low = low
	actor.stamina = 1.0
	await _ticks(35)
	var from := actor.global_position
	await _ticks(30)
	return actor.global_position.distance_to(from) * 2.0

func _run() -> void:
	var ground := StaticBody3D.new()
	var collision := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(100,.5,100)
	collision.shape = box
	ground.position.y = -.25
	ground.add_child(collision)
	root.add_child(ground)
	var actor := Scene.instantiate() as Player
	root.add_child(actor)
	actor.enabled = true
	var previous := await _pace(actor,Vector2.UP)
	_check(absf(previous-2.8)<.02,"existing non-Free walking profile remains 2.8 m/s")
	actor.free_pace = true
	for cases: Array in [[Vector2.UP,false,false,2.4], [Vector2(1,-1),false,false,2.4],
			[Vector2.UP,true,false,4.3], [Vector2.RIGHT,true,false,4.3],
			[Vector2.UP,true,true,1.35]]:
		var distance := await _pace(actor,cases[0],cases[1],cases[2])
		_check(absf(distance-float(cases[3]))<.02,
			"Free input %s, run %s, low %s: %.3f m/s" % [str(cases[0]),str(cases[1]),str(cases[2]),distance])
	actor.axis = Vector2.ZERO
	var before_brake := actor.global_position
	await _ticks(18)
	_check(actor.global_position.distance_to(before_brake) < .1 and actor.velocity.length() < .01,
		"Free braking comes to a stop without residual movement")
	actor.furniture_speed = .7
	var grip := await _pace(actor,Vector2.UP,true,false)
	_check(absf(grip-.7)<.02,"furniture speed cap still overrides sprint")
	actor.furniture_speed = 0.0
	actor.spawn(Vector3.ZERO,0.0)
	actor.axis = Vector2.UP
	actor.touch_run = true
	actor.stamina = 1.0
	await _ticks(353)
	_check(actor.stamina > .003 and actor.stamina < .045,"near 6 s of real sprint nearly exhausts stamina")
	await _ticks(16)
	_check(actor.stamina < .001 and actor._spent,"six-second sprint cap and exhaustion apply")
	actor.touch_run = false
	actor.axis = Vector2.ZERO
	await _ticks(35)
	_check(actor.stamina < .001,"stamina does not refill during the initial one-second break")
	await _ticks(165)
	_check(actor.stamina > .22 and actor.stamina < .29,"stamina refills gradually at the reference rate")
	await _ticks(20)
	_check(actor.stamina >= .27 and not actor._spent,"27 percent unlocks sprint again")
	var stop := StaticBody3D.new()
	var stop_shape := CollisionShape3D.new()
	var stop_box := BoxShape3D.new()
	stop_box.size = Vector3(5,3,.24)
	stop_shape.shape = stop_box
	stop.add_child(stop_shape)
	stop.position = Vector3(0,1.5,10.9)
	root.add_child(stop)
	actor.spawn(Vector3(0,0,10.42),PI)
	actor.stamina = .9
	actor.axis = Vector2.UP
	actor.touch_run = true
	await _ticks(26)
	var wall_stamina := actor.stamina
	var wall_position := actor.global_position
	await _ticks(78)
	_check(actor.global_position.is_equal_approx(wall_position) and actor.stamina >= wall_stamina,
		"holding sprint into a wall does not consume stamina")
	quit(0 if _failures == 0 else 1)
