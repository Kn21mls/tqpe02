extends SceneTree
const Power := preload("res://scripts/session/classroom_power.gd")
const Scene := preload("res://scenes/actors/Player.tscn")
const ENTRANCE_NORMAL := Vector3(Power.K, 0, -Power.K)

class DummyLight extends RefCounted:
	var enabled := false
	func set_room_305_power(value: bool) -> void:
		enabled = value

class Fixture extends Node3D:
	var assets := DummyLight.new()

func _initialize() -> void:
	_run.call_deferred()

func _run() -> void:
	var world := Fixture.new()
	root.add_child(world)
	var player := Scene.instantiate() as CharacterBody3D
	world.add_child(player)
	player.set_physics_process(false)
	var eye: Camera3D = player.get("eyes")
	var point := Power.CENTER + ENTRANCE_NORMAL * 0.8
	eye.global_position = point
	eye.look_at(Power.A)
	await physics_frame
	var reachable := Power.aimed(world, player)
	eye.look_at(Power.B)
	var both := Power.aimed(world, player)
	var on := Power.toggle(world) and world.assets.enabled
	var off := not Power.toggle(world) and not world.assets.enabled
	eye.look_at(Power.A + Vector3.UP)
	var off_target := not Power.aimed(world, player)
	eye.global_position = Power.CENTER - ENTRANCE_NORMAL * 0.8
	eye.look_at(Power.CENTER)
	var rear := not Power.aimed(world, player)
	eye.global_position = Power.CENTER + ENTRANCE_NORMAL * 2.0
	eye.look_at(Power.CENTER)
	var too_far := not Power.aimed(world, player)
	eye.global_position = point
	eye.look_at(Power.CENTER)
	var b := StaticBody3D.new()
	b.collision_layer = 1
	var shape := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(0.35,0.35,0.35)
	shape.shape = box
	b.add_child(shape)
	world.add_child(b)
	b.position = (point + Power.CENTER) * 0.5
	await physics_frame
	await physics_frame
	var occluded := not Power.aimed(world, player)
	if reachable and both and on and off and off_target and rear and too_far and occluded:
		print("CLASSROOM_POWER PASS both faces, light on/off, aim, wall side, range, occlusion")
		quit(0)
	else:
		printerr("CLASSROOM_POWER FAIL ", [reachable,both,on,off,off_target,rear,too_far,occluded])
		quit(1)
