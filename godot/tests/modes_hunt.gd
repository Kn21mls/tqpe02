extends SceneTree
## Deterministic rules and collision fixtures. These checks do not certify an
## ordinary school traversal or replace a two-client multiplayer playthrough.
const Rules := preload("res://scripts/modes/station_rules.gd")
const Director := preload("res://scenes/modes/ModeDirector.tscn")
const Hunt := preload("res://scripts/modes/hunt.gd")
const Monitor := preload("res://scripts/modes/monitor_ai.gd")
var errors := 0
var results := PackedStringArray()
var sent: Array[Dictionary] = []

class Fixture extends Node3D:
	var markers: Dictionary = {"hunter": Vector3(0, 0, 7)}
	func spawn_point() -> Vector3:
		return Vector3.ZERO
	func path_between(_start: Vector3, goal: Vector3) -> PackedVector3Array:
		return PackedVector3Array([goal])

func _initialize() -> void:
	call_deferred("_run")

func check(valid: bool, label: String) -> void:
	if not valid:
		errors += 1
		push_error("Hunt: " + label)

func _next(t: Dictionary, state: Dictionary) -> int:
	match t.kind:
		"sequence":
			return t.sequence[state.inputs.size()]
		"diagnose":
			var row: Array = t.sample.duplicate()
			row.reverse()
			return t.choices.find(row) + 1
		"balance":
			for mask in range(1, 8):
				var keys := []
				for i in 3:
					if mask & (1 << i):
						keys.append(i + 1)
				if Rules.lights(t, state.inputs + keys) == 7:
					return keys[0]
		"sync":
			return t.order[state.inputs.size()]
	return 0

func _golden() -> void:
	var rows := []
	for run_seed in [0, 1, 2, 3, 11, 64500, 1735263395, 4294967295]:
		for index in 8:
			var t := Rules.task(run_seed, index, 0, true)
			for stage in t.stages:
				t = Rules.task(run_seed, index, stage, true)
				rows.append([t.kind, t.stages, t.get("sequence", t.get("initial", t.get("sample", t.get("order")))), t.get("choices", [])])
				var p := Rules.open(t, 0)
				p.stage = stage
				for j in 9:
					var time := int(p.readyAt) + (750 + 2200 * j if t.kind == "sync" else 0)
					p = Rules.step(t, p, _next(t, p), time, "me")
					if p.is_empty() or p.stage > stage:
						break
				check(not p.is_empty() and p.stage == stage + 1, "solvable stage")
	check(rows.size() == 170 and JSON.stringify(rows).sha256_text() == "9358a4a3dd9a61c04abadb3b5ba8cbfb9be333adf61eb4d1d0c21a551382048e", "170 JS task vectors")
	var t := Rules.task(0, 0, 2, true)
	var p := Rules.open(t, 0)
	p.stage = 2
	p = Rules.step(t, p, t.order[0], 800, "one")
	check(Rules.step(t, p, t.order[0], 845, "one").is_empty(), "duplicate pulse")
	check(Rules.step(t, p, t.order[0], 845, "two").stage == 3, "shared pulse")
	var echo := Rules.task(0, 0, 0, true)
	var first := Rules.open(echo, 0)
	check(Rules.step(echo, first, 1, 100, "").is_empty(), "preview input")
	check(Rules.step(echo, first, 1 + (echo.sequence[0] % 3), 2000, "").miss, "echo miss")

func _run() -> void:
	_golden()
	var level := Fixture.new()
	for i in 8:
		level.markers["task.%d" % i] = Vector3(3 * i, 0, 0)
	root.add_child(level)
	var actor := CharacterBody3D.new()
	level.add_child(actor)
	var eyes := Camera3D.new()
	eyes.position.y = 1.62
	actor.add_child(eyes)
	var scene := Director.instantiate()
	level.add_child(scene)
	scene.finished.connect(func(value: String) -> void: results.append(value))
	scene.command.connect(func(value: Dictionary) -> void: sent.append(value))
	scene.setup("hunt", level, actor, eyes, "en", false)
	var game: Hunt = scene.active
	game.set_physics_process(false)
	check(not scene.use(), "no prep completion")
	var wall := StaticBody3D.new()
	level.add_child(wall)
	var shape := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(4, 3, 0.16)
	shape.shape = box
	wall.add_child(shape)
	wall.position = Vector3(0, 1.4, 3)
	await physics_frame
	await physics_frame
	check(not game.monitor.sees(eyes.global_position), "LOS blocked")
	game.monitor.hear(Vector3(0, 1, 0), 8)
	check(game.monitor.mood == Monitor.State.PATROL, "sound attenuated by wall")
	wall.queue_free()
	await physics_frame
	await physics_frame
	check(game.monitor.sees(eyes.global_position), "LOS restored")
	for k in 6:
		game.monitor._think(0.125, eyes.global_position, actor.global_position, false, false)
	check(game.monitor.mood == Monitor.State.CHASE, "reaction and chase")
	for k in 19:
		game.monitor._think(0.125, Vector3(12, 1, 0), Vector3(12, 0, 0), true, false)
	check(game.monitor.mood == Monitor.State.SEARCH and game.monitor.last_seen == Vector3.ZERO, "lost contact does not track the player")
	game.state.phase = "round"
	game.elapsed = 11.0
	for index in 3:
		actor.global_position = game.panels[index].global_position + Vector3.BACK
		check(scene.use(), "use within reach")
		game.elapsed += 2.2
		game._lid_step()
		check(game.active == index, "lid timing")
		var tries := 0
		while game.active >= 0 and tries < 35:
			tries += 1
			var t := game._task(index, int(game.progress.stage))
			var time: int = int(game.progress.readyAt) + (750 + game.progress.inputs.size() * 2200 if t.kind == "sync" else 1)
			game.elapsed = float(time) / 1000.0
			game._press(_next(t, game.progress))
			if tries == 1 and index == 0:
				var saved := game.progress.duplicate(true)
				game._close()
				scene.use()
				game.elapsed += 2.1
				game._lid_step()
				check(game.progress == saved, "resume same puzzle")
		check(index in game.done, "station complete")
	check(results.size() == 1 and game.ended, "quota result once")
	scene.setup("hunt", level, actor, eyes, "ru", true)
	var snapshot := {"game":{"role":"student", "phase":"round", "seconds":179, "panels":3, "caught":[], "round":1, "done":[], "huntSteps":{"seed":0, "states":{}, "sync":true}}, "players":[], "serverTime":11000}
	actor.global_position = Vector3.BACK
	scene.apply_snapshot(snapshot,"p")
	check(scene.use() and sent.back().type == "lid", "send lid")
	snapshot.game.openLids = [0]
	snapshot.game.huntSteps.states["0"] = Rules.open(Rules.task(0, 0, 0, true), 0)
	scene.apply_snapshot(JSON.parse_string(JSON.stringify(snapshot)), "p")
	game = scene.active
	game._press(1)
	check(sent.back().type == "panel" and sent.back().revision == 0 and game.progress.revision == 0, "no client progress")
	snapshot.game.done = [0]
	scene.apply_snapshot(JSON.parse_string(JSON.stringify(snapshot)), "p")
	check(game.active == -1 and game.done == [0], "server progress")
	level.queue_free()
	await process_frame
	await create_timer(0.12).timeout
	print("Hunt fixtures: ", errors, " failures")
	quit(1 if errors else 0)
