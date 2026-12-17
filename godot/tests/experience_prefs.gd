extends SceneTree
const Preferences := preload("res://scripts/ui/preferences.gd")
const HudSkin := preload("res://scripts/ui/hud_style.gd")
const Menu := preload("res://scripts/ui/main_menu.gd")
const Mode := preload("res://scripts/modes/mode.gd")

func _initialize() -> void:
	_run.call_deferred()

func _run() -> void:
	var f := "user://nis-test-%d.cfg" % Time.get_ticks_usec()
	var a := Preferences.new()
	a.music_volume = 19
	a.effects_volume = 0
	a.ui_volume = 32
	a.ambience_volume = 84
	a.msaa = 2
	a.stride_camera = false
	a.hud_size = 2
	a.hud_opacity = 0
	a.sensitivity = 119
	a.touch_sensitivity = 148
	assert(a.bind_movement(0,KEY_I))
	assert(a.bind_movement(1,KEY_S)) # swap with Back
	a.save(f)
	var b := Preferences.new()
	b.read(f)
	DirAccess.remove_absolute(ProjectSettings.globalize_path(f))
	b.apply(root)
	var good := a.durable and b.music_volume == 19 and b.ui_volume == 32 and b.ambience_volume == 84
	good = good and AudioServer.is_bus_mute(AudioServer.get_bus_index("SchoolFoley")) and not AudioServer.is_bus_mute(AudioServer.get_bus_index("SchoolUI"))
	good = good and root.msaa_3d == Viewport.MSAA_4X
	good = good and not b.stride_camera and b.hud_size == 2 and b.hud_opacity == 0 and b.hud_pixels(18) == 22
	good = good and b.sensitivity == 119 and b.touch_sensitivity == 148
	good = good and b.movement == PackedInt32Array([KEY_I,KEY_S,KEY_A,KEY_D])
	good = good and not b.bind_movement(0,KEY_E) and not b.bind_movement(4,KEY_K)
	var low_contrast := HudSkin.hint_panel(b)
	good = good and is_equal_approx(low_contrast.bg_color.a,0.75)
	b.hud_opacity = 2
	var high_contrast := HudSkin.hint_panel(b)
	good = good and is_equal_approx(high_contrast.bg_color.a,1.0)
	good = good and is_equal_approx(low_contrast.bg_color.a,0.75)
	var legacy := ConfigFile.new()
	legacy.set_value("ui","fov",83)
	legacy.set_value("ui","sensitivity",137)
	good = good and legacy.save(f) == OK
	var old := Preferences.new()
	old.read(f)
	good = good and old.fov == 83 and old.stride_camera and old.hud_size == 1 and old.hud_opacity == 1
	good = good and old.touch_sensitivity == 137 and old.movement == PackedInt32Array(Preferences.MOVE_DEFAULT)
	legacy.set_value("ui","hud_size",99)
	legacy.set_value("ui","hud_opacity",-99)
	legacy.set_value("ui","movement",PackedInt32Array([KEY_E,KEY_E,KEY_A,KEY_D]))
	good = good and legacy.save(f) == OK
	old.read(f)
	good = good and old.hud_size == 2 and old.hud_opacity == 0
	good = good and old.movement == PackedInt32Array(Preferences.MOVE_DEFAULT)
	DirAccess.remove_absolute(ProjectSettings.globalize_path(f))
	var buses := AudioServer.bus_count
	b.quality = 0
	b.msaa = -1
	b.apply(root)
	good = good and root.msaa_3d == Viewport.MSAA_DISABLED and buses == AudioServer.bus_count
	var menu := Menu.new()
	menu.prefs = b
	root.add_child(menu)
	menu.options()
	good = good and menu.find_child("more_hud_size",true,false) is Button
	good = good and menu.find_child("more_touch_sensitivity",true,false) is Button
	good = good and menu.find_child("more_stride_camera",true,false) is Button
	var bind := menu.find_child("movement_bind_0",true,false) as Button
	good = good and bind != null and bind.text.ends_with("I")
	good = good and menu.find_child("less_hud_opacity",true,false) is Button
	var mode := Mode.new()
	root.add_child(mode)
	mode.setup(null,null,null,"ru",false)
	mode.show_hint("2:59\nПочини три щитка")
	mode.apply_hud_preferences(b)
	good = good and mode._status.visible and mode._status_head.text == "2:59"
	good = good and mode._status_detail.text == "Почини три щитка"
	good = good and mode._status_head.get_theme_font_size("font_size") == 23
	good = good and is_equal_approx((mode._status.get_theme_stylebox("panel") as StyleBoxFlat).bg_color.a,1.0)
	menu.queue_free()
	mode.queue_free()
	await process_frame
	print("PREFERENCE_MIX_AND_HUD ", "PASS" if good else "FAIL")
	quit(0 if good else 1)
