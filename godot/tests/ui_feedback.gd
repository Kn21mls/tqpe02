extends SceneTree

const Feedback := preload("res://scripts/ui/feedback.gd")
const Preferences := preload("res://scripts/ui/preferences.gd")
var failures := 0


func _initialize() -> void:
	_run.call_deferred()


func _check(result: bool, label: String) -> void:
	if not result:
		failures += 1
		printerr("UI feedback: ", label)


func _capture(bus: StringName) -> AudioEffectCapture:
	var capture := AudioEffectCapture.new()
	capture.buffer_length = 1.0
	AudioServer.add_bus_effect(AudioServer.get_bus_index(bus), capture)
	return capture


func _peak(capture: AudioEffectCapture) -> float:
	var peak := 0.0
	for frame in capture.get_buffer(capture.get_frames_available()):
		peak = maxf(peak, maxf(absf(frame.x), absf(frame.y)))
	return peak


func _run() -> void:
	var prefs := Preferences.new()
	prefs.apply(root)
	var ui := _capture(Feedback.UI_BUS)
	var school_score := _capture(Feedback.SCORE_BUS)
	var feedback := Feedback.new()
	root.add_child(feedback)

	var signatures := {}
	for id: String in ["focus","view","yes","back","error","join","start","end"]:
		var clip: AudioStreamWAV = feedback.tones[id]
		_check(clip != null and clip.get_length() > 0.04 and clip.get_length() < 0.8,
			"finite one-shot cue: " + id)
		_check(clip.loop_mode == AudioStreamWAV.LOOP_DISABLED, "no looping sound: " + id)
		signatures[hash(clip.data)] = true
	_check(signatures.size() == 8, "all eight actions have distinct audio")
	_check(not feedback.cue("focus"), "quiet before trusted input")
	feedback.armed = true
	_check(not feedback.cue("missing"), "unknown cues are silent")
	_check(feedback.cue("focus"), "focus has a quiet click")
	_check(not feedback.cue("focus"), "hover storms are rate limited")
	_check(feedback.cue("yes"), "confirmation takes precedence over hover")
	_check(not feedback.cue("focus"), "focus cannot overlap an immediate semantic cue")
	await create_timer(0.24, true, false, true).timeout
	var ui_peak := _peak(ui)
	_check(ui_peak > 0.008 and ui_peak < 0.20, "actual audible but quiet UI PCM")
	_check(_peak(school_score) < 0.00001, "navigation must not play the Score bus")

	prefs.ui_volume = 0
	prefs.apply(root)
	_check(not feedback.cue("view"), "muted UI never enqueues feedback")
	await create_timer(0.20, true, false, true).timeout
	ui.clear_buffer()
	school_score.clear_buffer()
	_check(feedback.cue("start"), "independent Score still works with UI muted")
	_check(not feedback.cue("start"), "duplicate start within one transition is dropped")
	await create_timer(0.23, true, false, true).timeout
	var score_peak := _peak(school_score)
	_check(score_peak > 0.006 and score_peak < 0.10, "school PA stays quiet but audible")
	_check(_peak(ui) < 0.00001, "Score does not leak to the UI bus")
	feedback._notification(Node.NOTIFICATION_APPLICATION_FOCUS_OUT)
	_check(not feedback.cue("end"), "no background cues on focus loss")
	_check(not feedback.score.playing, "focus loss stops playback immediately")
	await create_timer(0.28, true, false, true).timeout  # Drain any pre-stop samples in the device buffer.
	school_score.clear_buffer()
	await create_timer(0.09).timeout
	_check(_peak(school_score) < 0.00001, "focus loss stops the PA tail")

	feedback._notification(Node.NOTIFICATION_APPLICATION_FOCUS_IN)
	prefs.ui_volume = 100
	prefs.music_volume = 0
	prefs.apply(root)
	_check(not feedback.cue("end"), "muted Score doesn't enqueue")
	_check(feedback.cue("join") and not feedback.cue("join"), "duplicate roster/reconnect cue dropped")
	_check(feedback.cue("error") and not feedback.cue("error"), "a repeated error does not chatter")
	prefs.volume = 0
	prefs.apply(root)
	_check(not feedback.cue("back"), "Master mute suppresses all new cues")
	feedback.begin_shutdown()
	feedback.armed = true  # A late input cannot re-arm an instance being disposed.
	_check(not feedback.cue("yes"), "terminal shutdown blocks late cues")
	_check(not feedback.score.playing, "terminal shutdown stops the score")
	for player in feedback.voices:
		_check(not player.playing, "terminal shutdown stops each UI voice")
	var deadline := Time.get_ticks_msec()+250
	while not feedback.shutdown_drained() and Time.get_ticks_msec() < deadline:
		await process_frame
	_check(feedback.shutdown_drained(), "audio mixer actually released the just-stopped cues")
	feedback.queue_free()
	await process_frame
	print("UI_FEEDBACK %s: 8 cues; UI peak %.4f, PA peak %.4f; gain routing, repeat and focus gates" %
		["PASS" if failures == 0 else "FAIL", ui_peak, score_peak])
	quit(0 if failures == 0 else 1)
