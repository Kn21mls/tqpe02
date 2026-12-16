extends RefCounted
const FILE := "user://nis-v1.cfg"
const KEYS := ["lang","quality","intensity","fov","volume","sensitivity","reduced","fps","vhs","auto_scale","msaa","effects_volume","ambience_volume","music_volume","ui_volume"]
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
var reduced := false
var fps := false
var vhs := false
var auto_scale := OS.has_feature("web")
var msaa := -1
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

func save(path := FILE) -> void:
	var cfg := ConfigFile.new()
	for key in KEYS: cfg.set_value("ui",key,get(key))
	durable = cfg.save(path) == OK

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
