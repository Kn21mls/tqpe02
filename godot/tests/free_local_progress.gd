extends SceneTree
const Progress := preload("res://scripts/session/local_progress.gd")
const Menu := preload("res://scripts/ui/main_menu.gd")
const Preferences := preload("res://scripts/ui/preferences.gd")
var failures := 0
var checks := 0

func _initialize() -> void:
	_run.call_deferred()

func _check(condition: bool, label: String) -> void:
	checks += 1
	if not condition:
		failures += 1
		printerr("FREE_LOCAL_PROGRESS: ", label)

func _run() -> void:
	var path := "user://nis-progress-test-%d.cfg" % Time.get_ticks_usec()
	var x := Progress.new(path)
	_check(x.level()==1 and x.earned().is_empty(),"fresh profile")
	_check(x.observe_plane(INF)=="" and x.observe_plane("50")=="" and x.observe_plane(120)=="" and x.best_plane==0,"reject invalid distances")
	_check(x.observe_plane(0.89)=="" and is_equal_approx(x.best_plane,0.89) and x.xp()==0,"save short legitimate personal best without award")
	_check(x.observe_plane(2.1)=="first-glide" and x.xp()==10 and x.feature_title(false)=="Пилот","first physical flight earns pilot")
	_check(x.observe_plane(2.3)=="" and x.xp()==10,"repeat does not award XP")
	var stale := Progress.new(path)
	x.observe_plane(9.0)
	_check(stale.observe_ball("missed",1,0,0).is_empty() and stale.xp()==10,"miss does not count")
	_check(stale.observe_ball("landed",1,2,1)==["first-flip","wall-rally"],"validated flip and rally exist")
	var read_again := Progress.new(path)
	_check(read_again.xp()==35 and read_again.level()==2 and read_again.best_plane==9.0,"reload level, preserved stronger record")
	_check(read_again.observe_ball("landed",3,8,3)==["clean-wall-rally"] and read_again.xp()==50,"third clean catch and duplicate gate")
	_check(read_again.observe_basket(0)=="" and read_again.observe_basket(1000)=="","invalid counts ignored")
	_check(read_again.observe_basket(1)=="first-basket" and read_again.xp()==60,"actual basket unlock unlocks once")
	_check(read_again.observe_basket(2)=="" and read_again.feature_title(true)=="Trick shot","title derived after physical achievements")
	var bad := ConfigFile.new()
	bad.set_value("earned","first-glide",1)
	bad.set_value("earned","fake_award",true)
	bad.set_value("records","plane",-7.0)
	bad.save(path)
	var malformed := Progress.new(path)
	_check(malformed.xp()==0 and malformed.best_plane==0,"reject invalid disk fields")
	DirAccess.remove_absolute(ProjectSettings.globalize_path(path))
	var menu := Menu.new()
	menu.prefs = Preferences.new()
	root.add_child(menu)
	menu.info()
	_check(menu.find_child("play",true,false) is Button and menu.page=="info","added Free progress keeps Play and rules")
	menu.queue_free()
	await process_frame
	print("FREE_LOCAL_PROGRESS checks=%d failures=%d" % [checks,failures])
	quit(0 if failures==0 else 1)
