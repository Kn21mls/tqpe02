extends SceneTree
## Captures mixed PCM, not merely AudioStreamPlayer.playing.
const Mix := preload("res://scripts/session/school_audio.gd")
var failures: Array[String] = []

func _initialize() -> void:
	_run.call_deferred()


func _check(condition: bool, description: String) -> void:
	if not condition:
		failures.append(description)
		printerr("School audio: ", description)


func _capture(index: int) -> AudioEffectCapture:
	var audio := AudioEffectCapture.new()
	AudioServer.add_bus_effect(index, audio)
	return audio


func _peak(audio: AudioEffectCapture) -> float:
	var peak := 0.0
	for frame in audio.get_buffer(audio.get_frames_available()):
		peak = maxf(peak, maxf(absf(frame.x), absf(frame.y)))
	return peak


func _run() -> void:
	var world := Node3D.new()
	root.add_child(world)
	var ceiling := StaticBody3D.new()
	ceiling.position.y = 4.0
	var shape := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(10.0, 0.3, 10.0)
	shape.shape = box
	ceiling.add_child(shape)
	world.add_child(ceiling)
	var eyes := Camera3D.new()
	eyes.position.y = 1.62
	world.add_child(eyes)
	eyes.make_current()
	var mix := Mix.new()
	world.add_child(mix)
	mix.configure(world, eyes)
	_check(Mix._clips.size() == 32, "all original waveforms are decoded")
	var unique := {}
	for clip in Mix._clips:
		unique[hash(clip.data)] = true
		_check(absf(clip.get_length() - 0.72) < 0.001, "legacy slot kept its duration")
	_check(unique.size() == 32, "the original bank must not collapse to duplicated placeholders")
	var effects := _capture(AudioServer.get_bus_index(Mix.EFFECTS))
	var ambience := _capture(AudioServer.get_bus_index(Mix.AMBIENCE))

	await create_timer(0.12).timeout
	_check(_peak(ambience) < 0.00001, "ambience must not leak before entering or after return")
	mix.set_running(true)
	await create_timer(0.24).timeout
	var hum_peak := _peak(ambience)
	_check(hum_peak > 0.005 and hum_peak < 0.085, "school idle hum has a real quiet signal")
	_check(_peak(effects) < 0.00001, "idle does not synthesize phantom action effects")

	mix.step(Vector3.ZERO, false, false)
	var first: AudioStream = mix._foot.stream
	await create_timer(0.24).timeout
	var step_peak := _peak(effects)
	_check(step_peak > 0.025, "walking mixes audible original foley")
	mix.step(Vector3.ZERO, false, false)
	_check(mix._foot.stream != first, "next footstep differs from the previous one")
	mix.step(Vector3.ZERO, false, false, false, &"wood")
	_check(mix._foot.stream in Mix._clips.slice(4, 8), "explicit wood surface uses its own original bank")
	mix.step(Vector3.ZERO, false, false, false, &"lino")
	_check(mix._foot.stream in Mix._clips.slice(0, 4), "linoleum keeps the original tile recording")
	_check(mix._foot.bus == Mix.LINO and AudioServer.get_bus_send(AudioServer.get_bus_index(Mix.LINO)) == Mix.EFFECTS,
		"linoleum damps the step without bypassing the Foley slider")
	mix._foot.stop()

	var beside := eyes.global_position + Vector3(0.5, 0.0, -1.8)
	mix.door(beside, true)
	_check(mix._voices[0].stream in Mix._clips.slice(16, 18), "open uses an original open recording")
	mix.door(beside, false)
	_check(mix._voices[1].stream in Mix._clips.slice(18, 20), "close uses a distinct original close recording")
	mix.contact(&"switch", beside)
	_check(mix._voices[2].stream == Mix._clips[21], "switch uses the original latch contact")
	await create_timer(0.29).timeout
	var door_peak := _peak(effects)
	_check(door_peak > 0.025, "a real listener receives spatial door/contact output")

	# The same sample, listener and source, with a physical wall added between.
	for voice in mix._voices: voice.stop()
	await create_timer(0.12).timeout
	effects.clear_buffer()
	mix._rng.seed = 106
	mix._last_clip.erase(&"open")
	mix.door(beside, true)
	await create_timer(0.25).timeout
	var clear_peak := _peak(effects)
	for voice in mix._voices: voice.stop()
	var wall := StaticBody3D.new()
	wall.position = eyes.global_position.lerp(beside,0.52)
	var wall_shape := CollisionShape3D.new()
	var wall_box := BoxShape3D.new()
	wall_box.size = Vector3(2.0,2.5,0.045)
	wall_shape.shape = wall_box
	wall.add_child(wall_shape)
	world.add_child(wall)
	await physics_frame
	await create_timer(0.12).timeout
	effects.clear_buffer()
	mix._rng.seed = 106
	mix._last_clip.erase(&"open")
	mix.door(beside, true)
	_check(mix._voices.any(func(voice: AudioStreamPlayer3D) -> bool:
		return voice.playing and voice.bus == Mix.OCCLUDED),"physical wall routes playback through the occlusion filter")
	await create_timer(0.25).timeout
	var blocked_peak := _peak(effects)
	_check(blocked_peak > 0.001 and blocked_peak < clear_peak * 0.60,
		"wall muffles rather than silences the same recorded door action")
	wall.position = eyes.global_position.lerp(beside,0.96)
	await physics_frame
	await physics_frame
	_check(not mix._wall_between_listener_and(beside),"the sound's own contact surface is not treated as a wall")
	wall.queue_free()
	print("SCHOOL_OCCLUSION clear=%.5f blocked=%.5f" % [clear_peak,blocked_peak])

	mix.set_cover(true, eyes.global_position)
	_check(is_equal_approx(mix._muffle.cutoff_hz, 780.0), "cover muffles effects")
	mix.set_cover(false, eyes.global_position)
	_check(is_equal_approx(mix._muffle.cutoff_hz, 20000.0), "leaving cover restores clear effects")

	mix.set_running(false)
	await create_timer(0.10).timeout  # Discard the current mixer buffer/filter tail.
	ambience.clear_buffer()
	effects.clear_buffer()
	mix.step(Vector3.ZERO, true, false)
	mix.door(beside, true)
	await create_timer(0.13).timeout
	_check(_peak(ambience) < 0.00001 and _peak(effects) < 0.00001, "pause stops audio and rejects new actions")

	AudioServer.set_bus_mute(0, true)
	mix.set_running(true)
	_check(AudioServer.is_bus_mute(0), "resuming a session does not override Master mute")
	AudioServer.set_bus_mute(0, false)
	await create_timer(0.18).timeout
	_check(_peak(ambience) > 0.005, "resuming actually restores the ambience")
	world.remove_child(mix)
	mix.queue_free()
	await create_timer(0.10).timeout
	ambience.clear_buffer()
	effects.clear_buffer()
	await create_timer(0.10).timeout
	_check(_peak(ambience) < 0.00001 and _peak(effects) < 0.00001, "teardown does not leak emitters")
	print("SCHOOL_AUDIO %s 32 unique original clips; idle peak %.4f, step %.4f, door %.4f" %
		["PASS" if failures.is_empty() else "FAIL", hum_peak, step_peak, door_peak])
	quit(0 if failures.is_empty() else 1)
