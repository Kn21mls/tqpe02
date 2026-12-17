extends RefCounted
const FILE := "user://nis-v1.cfg"
const MOVE_DEFAULT := [KEY_W, KEY_A, KEY_S, KEY_D]
# Do not steal the keys for mode actions, Space/Esc, switching items, or station arrows.
const MOVE_KEYS := [KEY_W, KEY_A, KEY_S, KEY_D, KEY_I, KEY_J, KEY_K, KEY_L,
	KEY_U, KEY_O, KEY_B, KEY_N, KEY_G, KEY_T]
const KEYS := ["lang","quality","intensity","fov","volume","sensitivity","touch_sensitivity","reduced","stride_camera","fps","vhs","auto_scale","msaa","effects_volume","ambience_volume","music_volume","ui_volume","hud_size","hud_opacity"]
const MIX := {"Master":"volume","SchoolFoley":"effects_volume","SchoolAmbience":"ambience_volume","SchoolScore":"music_volume","SchoolUI":"ui_volume"}
var lang := "ru"
var quality := 1
var intensity := 1
var fov := 72
var volume := 65
var effects_volume := 100
var ambience_volume := 100
var music_volume := 65
var ui_volume := 70
var sensitivity := 100
var touch_sensitivity := 100
var reduced := false
var stride_camera := true
var fps := false
var vhs := false
var auto_scale := OS.has_feature("web")
var msaa := -1
var hud_size := 1
var hud_opacity := 1
var movement := PackedInt32Array(MOVE_DEFAULT)
var durable := true

func read(path := FILE) -> void:
	var cfg := ConfigFile.new()
	if OS.has_feature("web"):
		var window := JavaScriptBridge.get_interface("window")
		if window != null:
			reduced = bool(window.matchMedia("(prefers-reduced-motion: reduce)").matches)
	if cfg.load(path) != OK: return
	for key in KEYS:
		var value: Variant = cfg.get_value("ui",key,get(key))
		if typeof(value)==typeof(get(key)): set(key,value)
	lang = "en" if lang == "en" else "ru"
	quality = clampi(quality,0,2)
	intensity = clampi(intensity,0,2)
	fov = clampi(fov,55,95)
	for key in MIX.values(): set(key,clampi(get(key),0,100))
	msaa = clampi(msaa,-1,2)
	sensitivity = clampi(sensitivity,25,250)
	# Existing profiles used one gain for both devices. Keep their old touch feel.
	var stored_touch: Variant = cfg.get_value("ui","touch_sensitivity",sensitivity)
	touch_sensitivity = clampi(int(stored_touch),25,250) if stored_touch is int else sensitivity
	hud_size = clampi(hud_size,0,2)
	hud_opacity = clampi(hud_opacity,0,2)
	movement = validated_movement(cfg.get_value("ui","movement",movement))

func save(path := FILE) -> void:
	var cfg := ConfigFile.new()
	for key in KEYS: cfg.set_value("ui",key,get(key))
	cfg.set_value("ui","movement",movement)
	durable = cfg.save(path) == OK

static func validated_movement(value: Variant) -> PackedInt32Array:
	if not value is PackedInt32Array or value.size() != MOVE_DEFAULT.size():
		return PackedInt32Array(MOVE_DEFAULT)
	var seen := {}
	for key: int in value:
		if not MOVE_KEYS.has(key) or seen.has(key): return PackedInt32Array(MOVE_DEFAULT)
		seen[key] = true
	return value.duplicate()

func bind_movement(slot: int, key: int) -> bool:
	if slot < 0 or slot >= movement.size() or not MOVE_KEYS.has(key): return false
	var other := movement.find(key)
	if other >= 0: movement[other] = movement[slot]
	movement[slot] = key
	return true

func movement_help() -> String:
	var result := PackedStringArray()
	for key: int in movement: result.append(OS.get_keycode_string(key))
	return " / ".join(result)

func hud_pixels(base: int) -> int:
	return roundi(base * [0.90, 1.0, 1.2][clampi(hud_size,0,2)])

func hud_panel_alpha() -> float:
	return [0.75, 0.90, 1.0][clampi(hud_opacity,0,2)]

func apply(viewport: Viewport) -> void:
	for label in MIX:
		var bus := AudioServer.get_bus_index(label)
		if bus < 0:
			bus = AudioServer.bus_count
			AudioServer.add_bus()
			AudioServer.set_bus_name(bus,label)
			AudioServer.set_bus_send(bus,&"Master")
		var level: int = get(MIX[label])
		AudioServer.set_bus_volume_db(bus,linear_to_db(maxf(0.0001,level*0.01)))
		AudioServer.set_bus_mute(bus,level == 0)
	viewport.scaling_3d_scale = [0.66,1.0,1.0][quality]
	viewport.mesh_lod_threshold = [2.0,1.25,0.85][quality]
	# No device-class guesses on mobile/Web. Auto upgrades only the high preset
	# and native desktop medium. Individual overrides always take priority.
	var automatic := [0,0 if OS.has_feature("web") or OS.has_feature("mobile") else 1,1]
	viewport.msaa_3d = [Viewport.MSAA_DISABLED,Viewport.MSAA_2X,Viewport.MSAA_4X][msaa if msaa >= 0 else automatic[quality]]
