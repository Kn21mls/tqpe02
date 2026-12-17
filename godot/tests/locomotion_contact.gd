extends SceneTree

const Scene := preload("res://scenes/actors/Player.tscn")
const Player := preload("res://scripts/actors/player.gd")
const LobbyScene := preload("res://scenes/ui/LivingSchool.tscn")
var _failures := 0
var _steps := 0


func _initialize() -> void:
	_verify.call_deferred()


func _wait_ticks(ticks: int) -> void:
	for i in ticks: await physics_frame


func _test(ok: bool, text: String) -> void:
	print("PASS " if ok else "FAIL ",text)
	if not ok: _failures += 1


func _box(at: Vector3, size: Vector3) -> void:
	var node := StaticBody3D.new()
	var collision := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = size
	collision.shape = box
	node.position = at
	node.add_child(collision)
	root.add_child(node)


func _verify() -> void:
	_box(Vector3(0,-0.25,0),Vector3(20,0.5,20))
	_box(Vector3(0,1.5,-2),Vector3(10,3,0.2))
	var actor := Scene.instantiate() as Player
	root.add_child(actor)
	actor.spawn(Vector3.ZERO,0.0)
	actor.enabled = true
	actor.stride.connect(func(_at: Vector3, _fast: bool) -> void: _steps += 1)
	await _wait_ticks(9)
	actor.axis = Vector2.UP
	await _wait_ticks(27)
	var clip: AnimationPlayer = actor.body.clips
	_test(actor.is_on_floor() and actor.global_position.z < -0.50
		and clip.current_animation == "walk" and clip.speed_scale > 0.0,"normal forward authored gait")
	await _wait_ticks(75)
	var steps := _steps
	var near_wall := actor.global_position
	await _wait_ticks(32)
	_test(near_wall.z < -1.5 and actor.global_position.is_equal_approx(near_wall)
		and _steps == steps and clip.current_animation == "idle"
		and absf(actor.eyes.position.y-Player.STANDING_EYE) < 0.001,
		"holding movement into the wall does not generate animation, steps or bob")
	actor.axis = Vector2.DOWN
	await _wait_ticks(23)
	_test(actor.global_position.z > near_wall.z+0.50 and clip.current_animation == "walk"
		and clip.speed_scale < 0.0,"actual backwards motion reverses local authored gait")
	actor.stride_camera = false
	var before_flat_walk := actor.global_position
	var before_flat_steps := _steps
	var flat := true
	for i in 48:
		await physics_frame
		flat = flat and is_equal_approx(actor.eyes.position.y,Player.STANDING_EYE)
	_test(flat and actor.global_position.z > before_flat_walk.z+1.5 and _steps > before_flat_steps
		and clip.current_animation == "walk","camera bob off leaves real walking, animation and footsteps running")
	actor.stride_camera = true
	var saw_bob := false
	for i in 22:
		await physics_frame
		saw_bob = saw_bob or absf(actor.eyes.position.y-Player.STANDING_EYE) > 0.003
	_test(saw_bob,"camera bob resumes without changing walking input")
	actor.reduced = true
	await _wait_ticks(3)
	_test(is_equal_approx(actor.eyes.position.y,Player.STANDING_EYE),"reduced motion takes priority over camera bob")
	actor.set_physics_process(false)
	clip.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
	actor.body.airborne = true
	actor.body.animate(0.0,0.016)
	var jump_duration := clip.get_animation("jump").length
	clip.advance(jump_duration+0.1)
	actor.body.animate(0.0,0.016)
	_test(clip.assigned_animation == "jump" and not clip.is_playing(),"long falls hold the jump end pose without restarting")
	actor.body.airborne = false
	actor.body.gesture("land",0.24)
	actor.body.animate(0.0,0.016)
	_test(clip.current_animation == "land","landing gesture follows a held jump")
	clip.advance(0.05)
	var first := clip.current_animation_position
	actor.body.gesture("land",0.24)
	actor.body.animate(0.0,0.016)
	clip.advance(0.05)
	_test(clip.current_animation_position > first+0.01,"repeated gesture snapshots do not rewind a live animation")
	var lobby := LobbyScene.instantiate()
	root.add_child(lobby)
	lobby.set_process(false)
	lobby.reduced = true
	lobby.inspecting = true
	lobby._process(1.0/120.0)
	var framed: Transform3D = lobby.shot.transform
	lobby._process(0.4)
	_test(lobby.weight == 1.0 and lobby.shot.transform.is_equal_approx(framed),
		"reduced motion inspects with a static frame and no delayed camera")
	lobby.inspecting = false
	lobby._process(1.0/120.0)
	_test(lobby.weight == 0.0,"reduced motion clears inspection in one frame")
	quit(0 if _failures == 0 else 1)
