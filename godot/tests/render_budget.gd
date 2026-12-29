extends SceneTree
const Budget := preload("res://scripts/session/render_budget.gd")

func _initialize() -> void:
	var b := Budget.new()
	b.configure(true,1,true)
	var ok := is_equal_approx(b.scale(),0.76)
	for i in 96: b.sample(1.0/20.0,true)
	ok = ok and b.scale() < 0.76 and b.scale() >= 0.50
	var low := b.scale()
	for i in 40: b.sample(0.2,false)
	ok = ok and is_equal_approx(low,b.scale())
	b.sample(30.0,true)
	ok = ok and is_equal_approx(low,b.scale())
	for i in 1300: b.sample(1.0/90.0,true)
	ok = ok and b.scale()>low and b.scale()<=1.0
	b.configure(true,0,false)
	for i in 2300: b.sample(1.0/90.0,true)
	ok = ok and is_equal_approx(b.scale(),0.66)
	b.configure(true,2,true)
	for i in 30: b.sample(0.22,true)
	ok = ok and b.scale()<=0.58
	b.configure(false,2,true)
	for i in 250: b.sample(0.2,true)
	ok = ok and is_equal_approx(b.scale(),1.0)
	if ok: print("RENDER_BUDGET PASS loss/recovery, background, quality cap, and manual mode")
	else: printerr("RENDER_BUDGET FAIL")
	quit(0 if ok else 1)
