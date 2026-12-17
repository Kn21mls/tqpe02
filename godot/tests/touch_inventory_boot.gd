extends SceneTree
## Actual Boot/GameSession with synthetic, independent screen touch indices.
const Boot := preload("res://scenes/Boot.tscn")
var boot: Node

func _initialize() -> void:
	_run.call_deferred()

func _wait_for(check: Callable, limit := 15000) -> bool:
	var end := Time.get_ticks_msec() + limit
	while not bool(check.call()):
		if Time.get_ticks_msec() > end: return false
		await process_frame
	return true

func _tap(point: Vector2, index: int) -> void:
	for pressed in [true,false]:
		var touch := InputEventScreenTouch.new()
		touch.index = index
		touch.position = point
		touch.pressed = pressed
		root.push_input(touch,true)

func _touch_center(control: Control) -> Vector2:
	return control.get_global_transform_with_canvas() * (control.size * 0.5)

func _finish(ok: bool, step: String) -> void:
	print("TOUCH_INVENTORY_BOOT %s %s" % ["PASS" if ok else "FAIL",step])
	quit(0 if ok else 1)

func _run() -> void:
	root.size = Vector2i(1280,720)
	boot = Boot.instantiate()
	root.add_child(boot)
	boot._action("play")
	if not await _wait_for(func() -> bool: return boot.game != null and boot.menu.page == "game"):
		_finish(false,"school does not start")
		return
	_tap(Vector2(820,480),1) # enter touch mode from a neutral place
	await process_frame
	var controls: Control = boot.touch_ui
	if not controls.visible or not controls.items_button.visible or controls.throw_button.visible:
		_finish(false,"inventory/throw initial visibility")
		return
	_tap(_touch_center(controls.items_button),2)
	if not boot.game.items.wheel_open or controls.visible:
		_finish(false,"wheel opens and owns the touch surface")
		return
	await process_frame
	var wheel: Control = boot.game.items._view
	# Select the centre of the actual tennis sector, including the ninth
	# basket slot on the approved 305 map. Do not bypass wheel input.
	var tennis := int(boot.game.items.IDS.find("tennis"))
	var angle := TAU * float(tennis) / float(boot.game.items._slot_count())
	var direction := Vector2(sin(angle),-cos(angle))
	_tap(wheel.get_global_transform_with_canvas() * (wheel.size * 0.5 + direction * 149.0),3)
	if boot.game.items.selected != "tennis" or not controls.visible or not controls.throw_button.visible:
		_finish(false,"tennis selected, throw button restored")
		return
	_tap(_touch_center(controls.throw_button),4)
	if boot.game.items._bodies.size() != 1:
		_finish(false,"touch launches exactly one physical item")
		return
	_finish(true,"normal school, wheel, tennis selection and real throw")
