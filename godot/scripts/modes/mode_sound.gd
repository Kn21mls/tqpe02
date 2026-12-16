extends RefCounted
## Small deterministic foley samples. The position and attenuation belong to
## each emitter. No music bed, microphone or recording of player audio.
static func sample(frequency: float, duration: float, grain: float) -> AudioStreamWAV:
	var rng := RandomNumberGenerator.new()
	rng.seed = int(frequency * 100)
	var stream := AudioStreamWAV.new()
	stream.format = AudioStreamWAV.FORMAT_16_BITS
	stream.mix_rate = 22050
	var data := PackedByteArray()
	var count := int(duration * stream.mix_rate)
	data.resize(count * 2)
	var low := 0.0
	for i in count:
		var t := float(i) / stream.mix_rate
		low = lerpf(low, rng.randf_range(-1.0, 1.0), 0.29)
		var tone := sin(TAU * frequency * t) * 0.32 + sin(TAU * 1.704 * frequency * t) * 0.15
		var envelope := minf(1.0, t * 370.0) * exp(-5.5 * t / duration)
		data.encode_s16(i * 2, int(24200.0 * envelope * lerpf(tone, low, grain)))
	stream.data = data
	return stream

static func emitter(parent: Node3D, sound: AudioStream, distance: float) -> AudioStreamPlayer3D:
	var node := AudioStreamPlayer3D.new()
	node.playback_type = AudioServer.PLAYBACK_TYPE_STREAM
	node.stream = sound
	node.max_distance = distance
	node.unit_size = 3.5
	node.volume_db = -6.0
	node.max_db = -4.0
	if AudioServer.get_bus_index(&"SchoolFoley") >= 0:
		node.bus = &"SchoolFoley"
	parent.add_child(node)
	return node
