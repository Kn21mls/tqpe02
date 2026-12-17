extends Node3D
## One presentation-only mixer per GameSession. The legacy CC0 sprite is
## decoded at build time, with the original 32 slot boundaries unchanged.

const BANK_PATH := "res://assets/generated/school-foley.bin"
const SLOT_BYTES := 17280 * 2
const SLOT_COUNT := 32
const SLOT_FORMAT := AudioStreamWAV.FORMAT_16_BITS
const EFFECTS := &"SchoolFoley"
const LINO := &"SchoolLino"
const OCCLUDED := &"SchoolOccluded"
const SPATIAL_RANGE := 16.0
const WALL_CUTOFF := 780.0
const WALL_GAIN := 0.37
const AMBIENCE := &"SchoolAmbience"
const BANKS := {
	&"hard": Vector2i(0, 4), &"wood": Vector2i(4, 4),
	&"soft": Vector2i(8, 4), &"sport": Vector2i(12, 4),
	&"open": Vector2i(16, 2), &"close": Vector2i(18, 2),
	&"unlock": Vector2i(20, 1), &"latch": Vector2i(21, 1),
	&"cloth": Vector2i(22, 2), &"impact": Vector2i(24, 2),
	&"metal": Vector2i(26, 2), &"tap": Vector2i(28, 2),
	&"paper": Vector2i(30, 2),
}
const SURFACES := [&"hard", &"wood", &"soft", &"sport"]
const POOL_SIZE := 6
const HUM_NORMAL := -31.0
const HUM_ATRIUM := -37.0
const HUM_EXTERIOR := -55.0
const HUM_COVER := -45.0

static var _clips: Array[AudioStreamWAV] = []
static var _ballast: AudioStreamWAV
var _foot: AudioStreamPlayer
var _hum: AudioStreamPlayer
var _voices: Array[AudioStreamPlayer3D] = []
var _muffle: AudioEffectLowPassFilter
var _camera: Camera3D
var _last_clip: Dictionary = {}
var _cursor := 0
var _rng := RandomNumberGenerator.new()
var _running := false
var _covered := false
var _foreground := true
var _target_hum := HUM_NORMAL
var _wall_probe := PhysicsRayQueryParameters3D.new()
var _probe_time := 0.0


func configure(_world: Node3D, camera: Camera3D) -> void:
	assert(is_inside_tree() and not is_instance_valid(_foot))
	_camera = camera
	_wall_probe.collision_mask = 1
	_rng.randomize()
	_load_bank()
	_ensure_ballast()
	_create_buses()
	_foot = _create_player(EFFECTS)
	_hum = _create_player(AMBIENCE)
	_hum.stream = _ballast
	_hum.volume_db = HUM_NORMAL
	for i in POOL_SIZE:
		var emitter := AudioStreamPlayer3D.new()
		emitter.playback_type = AudioServer.PLAYBACK_TYPE_STREAM
		emitter.bus = EFFECTS
		emitter.max_distance = SPATIAL_RANGE
		emitter.unit_size = 3.0
		emitter.max_db = -3.0
		_voices.append(emitter)
		add_child(emitter)
	set_physics_process(false)
	_update_cover_filter()


static func _load_bank() -> void:
	if not _clips.is_empty():
		return
	var encoded := FileAccess.get_file_as_bytes(BANK_PATH)
	if encoded.size() < 5 or encoded.slice(0, 4).get_string_from_ascii() != "NFA1":
		push_error("RC07 recorded school audio is missing. Re-import the Godot project assets.")
		return
	var samples := encoded.slice(4).decompress(SLOT_BYTES * SLOT_COUNT, FileAccess.COMPRESSION_DEFLATE)
	if samples.size() != SLOT_BYTES * SLOT_COUNT:
		push_error("Invalid recorded RC07 school audio sprite.")
		return
	for i in SLOT_COUNT:
		var stream := AudioStreamWAV.new()
		stream.format = SLOT_FORMAT
		stream.mix_rate = 24000
		stream.data = samples.slice(i * SLOT_BYTES, (i + 1) * SLOT_BYTES)
		_clips.append(stream)


static func _ensure_ballast() -> void:
	if _ballast != null:
		return
	var pcm := PackedByteArray()
	const RATE := 12000
	const FRAMES := RATE * 2
	pcm.resize(FRAMES * 2)
	for i in FRAMES:
		var t := float(i) / RATE
		var carrier := sin(TAU * 100.0 * t)
		var harmonic := 0.11 * sin(TAU * 200.5 * t) + 0.06 * sin(TAU * 300.0 * t)
		var drift := 0.93 + 0.045 * sin(TAU * 0.5 * t)
		pcm.encode_s16(i * 2, roundi(26400.0 * drift * (carrier + harmonic)))
	_ballast = AudioStreamWAV.new()
	_ballast.format = SLOT_FORMAT
	_ballast.mix_rate = RATE
	_ballast.data = pcm
	_ballast.loop_mode = AudioStreamWAV.LOOP_FORWARD
	_ballast.loop_begin = 0
	_ballast.loop_end = FRAMES


func _create_buses() -> void:
	var foley_index := _ensure_bus(EFFECTS)
	_ensure_bus(AMBIENCE)
	if AudioServer.get_bus_effect_count(foley_index) == 0:
		var filter := AudioEffectLowPassFilter.new()
		filter.cutoff_hz = 20000.0
		AudioServer.add_bus_effect(foley_index, filter)
	_muffle = AudioServer.get_bus_effect(foley_index, 0) as AudioEffectLowPassFilter
	# The original game uses the same shoe/tile recording on linoleum, with
	# a softer transient. Keep it under the existing Foley and cover controls.
	var lino_index := _ensure_bus(LINO)
	AudioServer.set_bus_send(lino_index,EFFECTS)
	if AudioServer.get_bus_effect_count(lino_index) == 0:
		var liner := AudioEffectLowPassFilter.new()
		liner.cutoff_hz = 1500.0
		AudioServer.add_bus_effect(lino_index,liner)
	var wall_index := _ensure_bus(OCCLUDED)
	AudioServer.set_bus_send(wall_index,EFFECTS)
	if AudioServer.get_bus_effect_count(wall_index) == 0:
		var wall_filter := AudioEffectLowPassFilter.new()
		wall_filter.cutoff_hz = WALL_CUTOFF
		AudioServer.add_bus_effect(wall_index,wall_filter)


static func _ensure_bus(label: StringName) -> int:
	var index := AudioServer.get_bus_index(label)
	if index < 0:
		index = AudioServer.bus_count
		AudioServer.add_bus()
		AudioServer.set_bus_name(index, label)
		AudioServer.set_bus_send(index, &"Master")
	return index


func _create_player(output: StringName) -> AudioStreamPlayer:
	var player := AudioStreamPlayer.new()
	# Runtime PCM buffers use the engine's mix callback; SAMPLE is unreliable
	# for transient resources in the single-threaded browser export.
	player.playback_type = AudioServer.PLAYBACK_TYPE_STREAM
	player.bus = output
	add_child(player)
	return player


func set_running(value: bool) -> void:
	_running = value
	_sync_running()


func _sync_running() -> void:
	if not is_instance_valid(_hum):
		return
	var audible := _running and _foreground
	set_physics_process(audible)
	if audible:
		if not _hum.playing:
			_probe_time = 0.0
			_hum.volume_db = _target_hum
			_hum.play()
	else:
		_hum.stop()
		_foot.stop()
		for voice in _voices:
			voice.stop()


func _notification(what: int) -> void:
	if what == NOTIFICATION_APPLICATION_FOCUS_OUT or what == NOTIFICATION_APPLICATION_PAUSED:
		_foreground = false
		_sync_running()
	elif what == NOTIFICATION_APPLICATION_FOCUS_IN or what == NOTIFICATION_APPLICATION_RESUMED:
		_foreground = true
		_sync_running()


func _exit_tree() -> void:
	_running = false
	_sync_running()
	if _muffle:
		_muffle.cutoff_hz = 20000.0


func _physics_process(delta: float) -> void:
	_probe_time -= delta
	if _probe_time <= 0.0 and is_instance_valid(_camera):
		_probe_time = 0.45
		var start := _camera.global_position
		var ceiling := PhysicsRayQueryParameters3D.create(start, start + Vector3.UP * 9.0, 1)
		var hit := _camera.get_world_3d().direct_space_state.intersect_ray(ceiling)
		if hit.is_empty():
			_target_hum = HUM_EXTERIOR
		elif start.distance_squared_to(hit.position) > 3.9 * 3.9:
			_target_hum = HUM_ATRIUM
		else:
			_target_hum = HUM_NORMAL
	_hum.volume_db = lerpf(_hum.volume_db, minf(_target_hum, HUM_COVER) if _covered else _target_hum,
		1.0 - exp(-4.8 * delta))


func _next(bank: StringName) -> AudioStreamWAV:
	if _clips.size() != SLOT_COUNT or not BANKS.has(bank):
		return null
	var range: Vector2i = BANKS[bank]
	var previous := int(_last_clip.get(bank, -1))
	var variant := _rng.randi_range(0, range.y - 1)
	if previous == variant and range.y > 1:
		variant = (variant + _rng.randi_range(1, range.y - 1)) % range.y
	_last_clip[bank] = variant
	return _clips[range.x + variant]


func step(_point: Vector3, sprinting: bool, crouched: bool, landed := false, surface := &"hard") -> void:
	if not _running or not _foreground or not is_instance_valid(_foot):
		return
	var sample := _next(surface if surface in SURFACES else &"hard")
	if sample == null:
		return
	_foot.stop()
	_foot.stream = sample
	_foot.bus = LINO if surface == &"lino" else EFFECTS
	_foot.volume_db = -26.0 if crouched else (-12.0 if landed or sprinting else -17.0)
	if surface == &"lino":
		_foot.volume_db += linear_to_db(0.90)
	_foot.pitch_scale = (0.93 if landed else 1.0) * _rng.randf_range(0.95, 1.055)
	_foot.play()


func door(point: Vector3, opened: bool) -> void:
	_spatial(&"open" if opened else &"close", point, -11.0)


func contact(kind: StringName, point: Vector3) -> void:
	var bank := &"latch" if kind == &"switch" else kind
	if BANKS.has(bank) and bank not in SURFACES:
		_spatial(bank, point, -16.0 if kind != &"cloth" else -20.0)


func set_cover(value: bool, point: Vector3) -> void:
	if _covered == value:
		return
	_covered = value
	_update_cover_filter()
	_spatial(&"close" if value else &"open", point, -13.0)


func _update_cover_filter() -> void:
	if _muffle:
		_muffle.cutoff_hz = 780.0 if _covered else 20000.0


func _wall_between_listener_and(point: Vector3) -> bool:
	if not is_instance_valid(_camera) or not _camera.is_inside_tree():
		return false
	var start := _camera.global_position
	var offset := point - start
	var distance := offset.length()
	if not is_finite(distance) or distance <= 0.35 or distance >= SPATIAL_RANGE:
		return false
	# The last 30 cm contain the contact's own door, floor, or locker panel.
	# Only static school collision can occlude; this never inspects other players.
	_wall_probe.from = start
	_wall_probe.to = point - offset * (0.30 / distance)
	return not _camera.get_world_3d().direct_space_state.intersect_ray(_wall_probe).is_empty()


func _spatial(bank: StringName, point: Vector3, db: float) -> void:
	if not _running or not _foreground or _voices.is_empty() or not point.is_finite():
		return
	var sample := _next(bank)
	if sample == null:
		return
	var emitter := _voices[_cursor]
	for i in _voices.size():
		var index := (_cursor + i) % _voices.size()
		if not _voices[index].playing:
			emitter = _voices[index]
			_cursor = index
			break
	_cursor = (_cursor + 1) % _voices.size()
	emitter.stop()
	emitter.global_position = point
	var blocked := _wall_between_listener_and(point)
	emitter.bus = OCCLUDED if blocked else EFFECTS
	emitter.volume_db = db + linear_to_db(WALL_GAIN) if blocked else db
	emitter.pitch_scale = _rng.randf_range(0.97, 1.04)
	emitter.stream = sample
	emitter.play()
