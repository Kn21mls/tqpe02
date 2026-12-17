extends SceneTree
const Scene := preload("res://scenes/actors/Player.tscn")
func _initialize() -> void:
	_test.call_deferred()

func _test() -> void:
	var a := Scene.instantiate()
	root.add_child(a)
	a.set_physics_process(false)
	a.set_process(false)
	a.enabled = true
	var total := -0.23
	a.look(Vector2(100,0))
	var ok: bool = a.rotation.y < -0.12 and a.rotation.y > total
	for i in 25: a._process(1.0/60.0)
	ok = ok and absf(a.rotation.y-total)<0.001
	a.spawn(Vector3.ZERO,0.0)
	a.look(Vector2(600,0))
	for i in 25: a._process(1.0/60.0)
	var flick: float = a.rotation.y
	a.spawn(Vector3.ZERO,0.0)
	for i in 6: a.look(Vector2(100,0))
	for i in 25: a._process(1.0/60.0)
	ok = ok and absf(flick+1.38)<0.001 and is_equal_approx(flick,a.rotation.y)
	a.rotation.y = 0.0
	a.reduced = true
	a.look(Vector2(100,0))
	ok = ok and absf(a.rotation.y-total)<0.001
	a.spawn(Vector3.ZERO,0.0)
	a.reduced = false
	a.look(Vector2(100,0))
	var after: float = a.rotation.y
	a.enabled = false
	a._process(0.1)
	ok = ok and is_equal_approx(after,a.rotation.y) and a.eyes.rotation.z==0.0
	print("CAMERA_RESPONSE " + ("PASS" if ok else "FAIL"))
	quit(0 if ok else 1)
