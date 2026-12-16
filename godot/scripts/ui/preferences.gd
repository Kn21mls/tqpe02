extends RefCounted
const FILE := "user://nis-v1.cfg"
var lang := "ru"
var quality := 1
var intensity := 1
var fov := 72
var volume := 65
var sensitivity := 100
var reduced := false
var fps := false
var vhs := false
var auto_scale := OS.has_feature("web")
var durable := true

func read() -> void:
	var cfg := ConfigFile.new()
	if cfg.load(FILE)!=OK: return
	lang = "en" if cfg.get_value("ui","lang")=="en" else "ru"
	for key in ["quality","intensity","fov","volume","sensitivity","reduced","fps","vhs","auto_scale"]:
		var value: Variant = cfg.get_value("ui",key,get(key))
		if typeof(value)==typeof(get(key)): set(key,value)
	quality = clampi(quality,0,2)
	intensity = clampi(intensity,0,2)
	fov = clampi(fov,55,95)
	volume = clampi(volume,0,100)
	sensitivity = clampi(sensitivity,25,250)

func save() -> void:
	var cfg := ConfigFile.new()
	for key in ["lang","quality","intensity","fov","volume","sensitivity","reduced","fps","vhs","auto_scale"]:
		cfg.set_value("ui",key,get(key))
	durable = cfg.save(FILE)==OK

func apply(viewport: Viewport) -> void:
	AudioServer.set_bus_volume_db(0,linear_to_db(maxf(0.0001,volume*0.01)))
	AudioServer.set_bus_mute(0,volume==0)
	viewport.scaling_3d_scale = [0.66,1.0,1.0][quality]
	viewport.mesh_lod_threshold = [2.0,1.25,0.85][quality]
	viewport.msaa_3d = Viewport.MSAA_2X if quality==2 else Viewport.MSAA_DISABLED
