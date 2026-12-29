extends SceneTree
## Focused virtual fixtures. The real menu/geometry is tested in boot_smoke.
const Flight := preload("res://scripts/session/paper_flight.gd")
const Cover := preload("res://scripts/session/local_cover.gd")
const PLAYER := preload("res://scenes/actors/Player.tscn")
var travelled := -1.0

class Fixture extends Node3D:
	var interactions := {"covers":[{"id":"test-cover","entry":[0.0,1.62,0.0],"threshold":[0.0,1.18,-0.8]}]}

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var world := Fixture.new()
	root.add_child(world)
	var floor_body := StaticBody3D.new()
	var shape := CollisionShape3D.new()
	var floor_box := BoxShape3D.new()
	floor_box.size = Vector3(42,0.3,42)
	shape.shape = floor_box
	floor_body.add_child(shape)
	floor_body.position.y = -0.15
	world.add_child(floor_body)
	var player := PLAYER.instantiate()
	world.add_child(player)
	player.spawn(Vector3.ZERO,0.0)
	var cover := Cover.new()
	await physics_frame
	await physics_frame
	var start: Vector3 = player.eyes.position
	var key := cover.target(world,player.eyes.global_position,Vector3(0.0,-0.44,-0.80).normalized())
	if key != "test-cover" or not cover.set_confirmed(world,player,key) or not player.get_meta("hidden_in_cover") or player.is_physics_processing():
		printerr("Cover did not acquire a valid virtual slot")
		quit(1)
		return
	cover.exit()
	if not player.eyes.position.is_equal_approx(start) or player.get_meta("hidden_in_cover") or not player.is_physics_processing():
		printerr("Cover exit failed to restore the same view and mobility")
		quit(1)
		return
	var flight := Flight.new()
	world.add_child(flight)
	flight.landed.connect(func(distance: float) -> void: travelled = distance)
	flight.launch(Vector3(0,1.5,0),Vector3.FORWARD)
	for _frame in range(310):
		if travelled>=0.0: break
		await physics_frame
	if travelled<4.0 or travelled>26.0:
		printerr("Paper flight failed to land in a plausible range: ",travelled)
		quit(1)
	else:
		print("FREE_INTERACTIONS PASS cover restore, paper distance ",travelled)
		quit()
