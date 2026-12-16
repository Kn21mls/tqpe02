extends SceneTree
const Preferences := preload("res://scripts/ui/preferences.gd")
func _initialize() -> void:
	var f := "user://nis-test-%d.cfg" % Time.get_ticks_usec()
	var a := Preferences.new()
	a.music_volume = 19
	a.effects_volume = 0
	a.ui_volume = 32
	a.ambience_volume = 84
	a.msaa = 2
	a.save(f)
	var b := Preferences.new()
	b.read(f)
	DirAccess.remove_absolute(ProjectSettings.globalize_path(f))
	b.apply(root)
	var good := a.durable and b.music_volume == 19 and b.ui_volume == 32 and b.ambience_volume == 84
	good = good and AudioServer.is_bus_mute(AudioServer.get_bus_index("SchoolFoley")) and not AudioServer.is_bus_mute(AudioServer.get_bus_index("SchoolUI"))
	good = good and root.msaa_3d == Viewport.MSAA_4X
	var buses := AudioServer.bus_count
	b.quality = 0
	b.msaa = -1
	b.apply(root)
	good = good and root.msaa_3d == Viewport.MSAA_DISABLED and buses == AudioServer.bus_count
	print("PREFERENCE_MIX ", "PASS" if good else "FAIL")
	quit(0 if good else 1)
