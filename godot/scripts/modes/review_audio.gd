extends AudioStreamPlayer
## Audible feedback for actual events in one accepted replay. No external
## audio, no microphone data, no event creation or room authority changes.
const Sound := preload("res://scripts/modes/mode_sound.gd")
const FRAME_GAP := 240
const CLOCK_SLACK := 48
const EVENT_LAG := 130
const CUE_GAP := 280
const START_TOLERANCE := 180
const MAX_EVENTS := 16
const MAX_DURATION := 24000
const CUES := {"door": &"door", "stunt": &"landing"}

var _clips: Dictionary = {}
var _id := -1
var _start := 0
var _by := ""
var _cut := 0
var _offset := 0
var _observed_early := false
var _last_at := -1
var _last_stamp := -1
var _last_cue := -1
var _silent_gap := false
var _foreground := true

func _ready() -> void:
	playback_type = AudioServer.PLAYBACK_TYPE_STREAM
	# GameSession instantiates this existing mix before starting its mode.
	if AudioServer.get_bus_index(&"SchoolFoley") >= 0:
		bus = &"SchoolFoley"
	volume_db = -14.0

static func _number(value: Variant) -> bool:
	return (value is int or value is float) and is_finite(float(value))

func clear() -> void:
	_id = -1
	_last_at = -1
	_silent_gap = false
	stop()

func observe(view: Dictionary, server_now: int) -> void:
	var id: Variant = view.get("clip")
	var start: Variant = view.get("at")
	var offset: Variant = view.get("offset",0)
	var cut: Variant = view.get("cut",0)
	var by: Variant = view.get("by","")
	if not _number(id) or float(id) != floorf(float(id)) or id < 1 or id > 2147483647 \
			or not _number(start) or start < 0 or start > 10000000000000 \
			or not _number(offset) or offset < 0 or offset > MAX_DURATION \
			or not _number(cut) or cut not in [0,1,2] or not by is String:
		clear()
		return
	if _id == int(id) and _start == int(start) and _by == by and _offset == int(offset) and _cut == int(cut):
		return
	_id = int(id)
	_start = int(start)
	_by = by
	_offset = int(offset)
	_cut = int(cut)
	_observed_early = server_now <= _start
	_last_at = -1
	_last_stamp = -1
	_last_cue = -1
	_silent_gap = not _foreground
	stop()

func silence() -> void:
	_silent_gap = true
	if playing: stop()

func _notification(what: int) -> void:
	if what == NOTIFICATION_APPLICATION_FOCUS_OUT:
		_foreground = false
		silence()
	elif what == NOTIFICATION_APPLICATION_FOCUS_IN:
		_foreground = true

func _sign(chosen: StringName, stamp: int) -> StringName:
	_last_cue = stamp
	return chosen

func next_cue(clip: Dictionary, position: int, stamp: int, audible := true) -> StringName:
	var duration: Variant = clip.get("duration")
	if _id < 1 or clip.get("id") != _id or not _number(duration) or duration < 500 \
			or duration > MAX_DURATION or _offset > duration or position < _offset:
		return &""
	var at := mini(position,int(duration))
	var previous := _last_at
	var first := previous < 0
	var gap := stamp - _last_stamp
	if not first and gap < 0:
		return &""
	_last_stamp = stamp
	_last_at = maxi(_last_at,at)
	var was_silent := _silent_gap
	audible = audible and _foreground
	_silent_gap = not audible
	if not audible or was_silent:
		return &""
	if first:
		if _observed_early and _cut != 2 and at < duration and at - _offset <= START_TOLERANCE:
			return _sign(&"start",stamp)
		return &""
	var delta := at - previous
	if delta <= 0 or delta > FRAME_GAP or gap > FRAME_GAP or delta > gap + CLOCK_SLACK:
		return &""
	if _last_cue >= 0 and stamp - _last_cue < CUE_GAP:
		return &""
	if at == int(duration):
		return _sign(&"end",stamp) if _cut != 1 else &""
	var events: Variant = clip.get("events")
	if not events is Array: return &""
	var latest := -1.0
	var chosen := &""
	for i in mini(events.size(),MAX_EVENTS):
		var event: Variant = events[i]
		if not event is Dictionary: continue
		var kind: Variant = event.get("kind")
		var event_at: Variant = event.get("at")
		if kind is String and CUES.has(kind) and _number(event_at) and event_at > previous \
				and event_at <= at and at - event_at <= EVENT_LAG and event_at > latest:
			chosen = CUES[kind]
			latest = float(event_at)
	return _sign(chosen,stamp) if chosen != &"" else &""

func tick(clip: Dictionary, position: int, stamp: int) -> void:
	var cue := next_cue(clip,position,stamp)
	if cue == &"": return
	if not _clips.has(cue):
		match cue:
			&"start": _clips[cue] = Sound.sample(304.0,0.067,0.52)
			&"end": _clips[cue] = Sound.sample(174.0,0.087,0.64)
			&"door": _clips[cue] = Sound.sample(97.0,0.103,0.81)
			&"landing": _clips[cue] = Sound.sample(62.0,0.095,0.72)
	stream = _clips[cue]
	play()
