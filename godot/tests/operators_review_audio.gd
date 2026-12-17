extends SceneTree
const Playback := preload("res://scripts/modes/review_audio.gd")
var checks := 0
var failures := 0

func _initialize() -> void:
	_run.call_deferred()

func _expect(condition: bool, label: String) -> void:
	checks += 1
	if not condition:
		failures += 1
		printerr("REVIEW_AUDIO: ",label)

func _take(events: Array = []) -> Dictionary:
	return {"id":1,"duration":1000,"events":events}

func _run() -> void:
	AudioServer.add_bus()
	var bus := AudioServer.bus_count-1
	AudioServer.set_bus_name(bus,&"SchoolFoley")
	var cap := AudioEffectCapture.new()
	cap.buffer_length = 1.0
	AudioServer.add_bus_effect(bus,cap)
	var player := Playback.new()
	root.add_child(player)
	var clip := _take([{"at":310,"kind":"door"},{"at":450,"kind":"voice"},
		{"at":610,"kind":"stunt"},{"at":930,"kind":"door"}])
	player.observe({"clip":1,"at":2000},1990)
	player.tick(clip,10,1000)
	_expect(player.bus == &"SchoolFoley" and player.playing,"start sound is local and routed through existing Foley")
	var started := Time.get_ticks_msec()
	while cap.get_frames_available() < 2300 and Time.get_ticks_msec()-started < 1500:
		await process_frame
	var peak := 0.0
	for pair in cap.get_buffer(cap.get_frames_available()):
		peak = maxf(peak,absf(pair.x))
	_expect(peak > 0.008 and peak < 0.20 and cap.get_discarded_frames()==0,"real mixed quiet PCM, no capture loss")
	_expect(player.next_cue(clip,120,1110)==&"","no cue before event")
	_expect(player.next_cue(clip,280,1270)==&"","no anticipatory door")
	_expect(player.next_cue(clip,320,1310)==&"door","accepted door cue follows captured event")
	_expect(player.next_cue(clip,460,1450)==&"","audio of real voices is never replayed")
	_expect(player.next_cue(clip,620,1610)==&"landing","accepted physical landing cue")
	_expect(player.next_cue(clip,620,1620)==&"","a repeated frame cannot duplicate a sound")
	_expect(player.next_cue(clip,820,1810)==&"","ordinary gap no cue")
	_expect(player.next_cue(clip,950,1940)==&"door","second recorded door")
	_expect(player.next_cue(clip,1000,1990)==&"","cooldown also prevents overlapping tape stop")
	player.observe({"clip":1,"at":5000,"offset":300},5010)
	_expect(player.next_cue(clip,320,3000)==&"","late join or seek never plays backlog")
	player.silence()
	_expect(not player.playing,"pause/focus loss stops the emitter")
	_expect(player.next_cue(clip,460,3140)==&"","resuming is silent across hidden frames")
	_expect(player.next_cue(clip,620,3300)==&"landing","rearms after established continuous playback")
	player.observe({"clip":1,"at":6000,"cut":2},5999)
	_expect(player.next_cue(clip,5,4000)==&"","second duet cut is not a new audible recording")
	_expect(player.next_cue(clip,620,4620)==&"","large skip or a stalled render never replays old cues")
	player.observe({"clip":1,"at":7000,"cut":1,"offset":950},6999)
	_expect(player.next_cue(clip,975,5000)==&"start","first Duet cut can cue from its authorized offset")
	_expect(player.next_cue(clip,1000,5300)==&"","first duet cut does not play tape stop")
	player.observe({"clip":1,"at":8000,"offset":970},8010)
	player.next_cue(clip,980,6000)
	_expect(player.next_cue(clip,1000,6020)==&"end","continuously played final frame ends the take once")
	_expect(player.next_cue(clip,1005,6025)==&"","ending audio cannot repeat")
	player.observe({"clip":"unsafe","at":9000},8990)
	_expect(player.next_cue(clip,10,7000)==&"","invalid clock/clip cleared")
	player.queue_free()
	await process_frame
	print("OPERATORS_REVIEW_AUDIO checks=%d failures=%d PCM_peak=%.5f" % [checks,failures,peak])
	quit(0 if failures == 0 else 1)
