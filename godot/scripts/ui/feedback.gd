extends Node
## The interface sounds like keys, relays and a distant school PA. No loop,
## source recordings, microphone, or pitched navigation beeps.

const RATE := 16000
const UI_BUS := &"SchoolUI"
const SCORE_BUS := &"SchoolScore"
const FOCUS_WAIT := 160
const MAX_PENDING_PLAYBACKS := 32
const LEVEL := {"focus": -25.0, "view": -16.0, "yes": -14.0, "back": -17.0,
	"error": -16.0, "join": -18.0}
const REPEAT := {"view": 65, "yes": 75, "back": 75, "error": 360, "join": 320,
	"start": 550, "end": 550}

var voices: Array[AudioStreamPlayer] = []
var tones: Dictionary[String, AudioStreamWAV] = {}
var score: AudioStreamPlayer
var cursor := 1
var armed := false
var _foreground := true
var _last_focus := -1000
var _last_action := -1000
var _last_cue: Dictionary[String, int] = {}
var _shutdown := false
var _pending_playbacks: Array[int] = []


func _ready() -> void:
	for i in 3:
		voices.append(_voice(UI_BUS))
	score = _voice(SCORE_BUS)
	score.volume_db = -20.0
	tones = {
		"focus": _relay(0.050, [[0.003,0.73]], 412.0, 84.0, 17),
		"view": _relay(0.112, [[0.004,0.78],[0.024,0.28]], 326.0, 43.0, 29),
		"yes": _relay(0.090, [[0.002,0.94],[0.017,0.23]], 454.0, 71.0, 41),
		"back": _relay(0.115, [[0.003,0.49],[0.031,0.55]], 203.0, 59.0, 53),
		"error": _relay(0.181, [[0.003,0.68],[0.110,0.48]], 194.0, 90.0, 67),
		"join": _relay(0.141, [[0.004,0.54],[0.072,0.80]], 287.0, 54.0, 79),
		"start": _relay(0.69, [[0.003,0.34],[0.032,0.53]], 436.0, 8.0, 83, true),
		"end": _relay(0.61, [[0.006,0.22],[0.252,0.37]], 364.0, 10.8, 97, true),
	}


func _voice(bus: StringName) -> AudioStreamPlayer:
	var voice := AudioStreamPlayer.new()
	voice.playback_type = AudioServer.PLAYBACK_TYPE_STREAM
	voice.bus = bus
	add_child(voice)
	return voice


func _relay(seconds: float, contacts: Array, resonance: float, damping: float, seed: int,
		pa := false) -> AudioStreamWAV:
	var clip := AudioStreamWAV.new()
	clip.mix_rate = RATE
	clip.format = AudioStreamWAV.FORMAT_16_BITS
	var frames := roundi(seconds * RATE)
	var raw := PackedByteArray()
	raw.resize(frames * 2)
	var rng := RandomNumberGenerator.new()
	rng.seed = seed
	var mellow := 0.0
	for i in frames:
		var t := float(i) / RATE
		var white := rng.randf_range(-1.0, 1.0)
		mellow = lerpf(mellow, white, 0.35)
		var sample := 0.0
		for point: Array in contacts:
			var age := t - float(point[0])
			if age <= 0.0 or age > 0.16:
				continue
			var attack := minf(1.0, age * 2100.0)
			var snap := (white - mellow) * 0.60 * exp(-age * 180.0)
			var body := mellow * 0.38 * exp(-age * 58.0)
			var ring := _ring(age, resonance, damping) * 0.13
			sample += float(point[1]) * attack * (snap + body + ring)
		if pa:
			# A single inharmonic strike and its quiet hallway reflection, not
			# a jingle. The start/end relays share an old speaker enclosure.
			sample += 0.48 * _ring(t - 0.038, resonance, damping)
			sample += 0.13 * _ring(t - 0.082, resonance * 0.998, damping * 1.12)
		var bounded := clampf(sample * minf(1.0, (seconds - t) * 74.0), -0.76, 0.76)
		raw.encode_s16(i * 2, roundi(32767.0 * bounded))
	clip.data = raw
	return clip


static func _ring(t: float, frequency: float, damping: float) -> float:
	if t <= 0.0:
		return 0.0
	var x := TAU * t * frequency
	return (sin(x) + 0.20 * sin(1.413 * x) + 0.13 * sin(2.763 * x)) 		* minf(1.0, t * 135.0) * exp(-damping * t)


static func _audible(bus: StringName) -> bool:
	var index := AudioServer.get_bus_index(bus)
	return index >= 0 and not AudioServer.is_bus_mute(index) and not AudioServer.is_bus_mute(0)


func cue(id: String) -> bool:
	if _shutdown or not armed or not _foreground or not tones.has(id):
		return false
	var is_score := id in ["start","end"]
	if not _audible(SCORE_BUS if is_score else UI_BUS):
		return false
	var now := Time.get_ticks_msec()
	if id == "focus":
		if now - _last_focus < FOCUS_WAIT or now - _last_action < FOCUS_WAIT:
			return false
		_last_focus = now
	else:
		if now - _last_cue.get(id, -1000) < REPEAT[id]:
			return false
		_last_cue[id] = now
		_last_action = now
		# An immediate actual selection takes precedence over noisy hover.
		voices[0].stop()
	if is_score:
		_play(score, tones[id])
		return true
	var voice := voices[0] if id == "focus" else voices[cursor]
	if id != "focus":
		cursor = 1 if cursor == 2 else 2
	voice.volume_db = LEVEL[id]
	_play(voice, tones[id])
	return true


func _play(voice: AudioStreamPlayer, clip: AudioStreamWAV) -> void:
	voice.stop()
	voice.stream = clip
	voice.play()
	if OS.has_feature("pc"):
		var playback := voice.get_stream_playback()
		if playback:
			_prune_playbacks()
			# IDs do not themselves keep audio resource references alive.
			if _pending_playbacks.size() >= MAX_PENDING_PLAYBACKS: _pending_playbacks.pop_front()
			_pending_playbacks.append(playback.get_instance_id())


func _prune_playbacks() -> void:
	for i in range(_pending_playbacks.size()-1, -1, -1):
		if not is_instance_id_valid(_pending_playbacks[i]): _pending_playbacks.remove_at(i)


func begin_shutdown() -> void:
	_shutdown = true
	armed = false
	_stop()


func shutdown_drained() -> bool:
	_prune_playbacks()
	return _pending_playbacks.is_empty()


func _notification(what: int) -> void:
	if what in [NOTIFICATION_APPLICATION_FOCUS_OUT, NOTIFICATION_APPLICATION_PAUSED]:
		_foreground = false
		_stop()
	elif what in [NOTIFICATION_APPLICATION_FOCUS_IN, NOTIFICATION_APPLICATION_RESUMED]:
		_foreground = true


func _exit_tree() -> void:
	begin_shutdown()


func _stop() -> void:
	for voice in voices:
		if is_instance_valid(voice):
			voice.stop()
	if is_instance_valid(score):
		score.stop()
