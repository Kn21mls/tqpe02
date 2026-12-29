extends SceneTree
## Contract fixture: a delayed authoritative spawn must not ready an old
## tile or block movement when that old spawn tile is later evicted.

class WorldFixture extends Node3D:
	var interactions := {"covers":[]}
	var tracked := Vector3.INF
	var loaded := false
	func track(point: Vector3) -> void: tracked = point
	func apply_doors(_records: Array, _instant: bool) -> void: pass
	func is_ready_for_play() -> bool: return true
	func is_ready_at(point: Vector3) -> bool: return loaded and point==tracked

class ActorFixture extends CharacterBody3D:
	var spawn_count := 0
	func spawn(feet: Vector3, yaw: float, _pitch: float) -> void:
		global_position = feet
		rotation.y = yaw
		spawn_count += 1

class ModeFixture extends Node:
	signal command(packet: Dictionary)
	func handle_event(_packet: Dictionary) -> void: pass
	func apply_snapshot(_packet: Dictionary,_me: String) -> void: pass

class RoomFixture extends "res://scripts/net/room_session.gd":
	var accepted := PackedStringArray()
	func synchronized() -> bool: return true
	func command(packet: Dictionary) -> int:
		accepted.append(str(packet.type))
		return accepted.size()

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var world := WorldFixture.new()
	root.add_child(world)
	var actor := ActorFixture.new()
	world.add_child(actor)
	var eyes := Camera3D.new()
	actor.add_child(eyes)
	var director := ModeFixture.new()
	world.add_child(director)
	var room := RoomFixture.new()
	root.add_child(room)
	room.set_process(false)
	room.player_id = "0"
	room.mode = "hunt"
	var packet := {"game":{"round":1,"phase":"loading"},"players":[]}
	room.snapshot = packet
	room.bind_game(world,actor,eyes,director)
	var ok: bool = actor.spawn_count==0 and room.accepted.is_empty() and not room.can_move()
	packet.game.spawn = [19.0,3.0,32.0,0.45]
	room.updated.emit(packet)
	ok = ok and actor.spawn_count==1 and actor.global_position==Vector3(19,3,32)
	ok = ok and room.accepted.is_empty() and not room.can_move()
	world.loaded = true
	room.updated.emit(packet)
	ok = ok and room.accepted == PackedStringArray(["ready"])
	packet.game.phase = "round"
	ok = ok and room.can_move()
	world.loaded = false
	ok = ok and room.can_move()
	room.unbind_game()
	ok = ok and not room.can_move()
	print("SPAWN_READINESS " + ("PASS" if ok else "FAIL"))
	quit(0 if ok else 1)
