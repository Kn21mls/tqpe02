extends SceneTree
## Synthetic real viewport events exercise independent fingers, not Button
## callbacks. Explicitly does not assert physical phone timing.
const Mode := preload("res://scripts/modes/mode.gd")
const Touch := preload("res://scripts/session/touch_input.gd")
const PlayerScene := preload("res://scenes/actors/Player.tscn")
const Player := preload("res://scripts/actors/player.gd")
var actor: Player
var overlay: Touch
var checks := 0
var failures := 0
var uses := 0
var item_opens := 0
var throws := 0
var practice_starts := 0
var furniture_turns: Array[float] = []
var pauses := 0
var mode_actions := 0

func _initialize() -> void:
	_run.call_deferred()

func _expect(ok: bool, label: String) -> void:
	checks += 1
	if not ok:
		failures += 1
		push_error("TOUCH " + label)

func _event(index: int, point: Vector2, down := true, cancel := false) -> void:
	var event := InputEventScreenTouch.new()
	event.index = index
	event.position = point
	event.pressed = down
	event.canceled = cancel
	root.push_input(event,true)

func _drag(index: int, point: Vector2, step: Vector2) -> void:
	var event := InputEventScreenDrag.new()
	event.index = index
	event.position = point
	event.relative = step
	event.screen_relative = step
	root.push_input(event,true)

func _point(action: StringName) -> Vector2:
	var button := overlay.get_node(String(action).capitalize().replace(" ","")) as Button
	return button.get_global_transform_with_canvas() * (button.size / 2.0)

func _tap(index: int, action: StringName) -> void:
	var point := _point(action)
	_event(index,point)
	_event(index,point,false)

func _accept(pressed: bool) -> void:
	var event := InputEventAction.new()
	event.action = &"ui_accept"
	event.pressed = pressed
	root.push_input(event,true)

func _fake_mouse(point: Vector2, pressed: bool) -> void:
	var event := InputEventMouseButton.new()
	event.device = InputEvent.DEVICE_ID_EMULATION
	event.position = point
	event.global_position = point
	event.button_index = MOUSE_BUTTON_LEFT
	event.pressed = pressed
	root.push_input(event,true)

func _run() -> void:
	root.size = Vector2i(1280,720)
	actor = PlayerScene.instantiate() as Player
	root.add_child(actor)
	actor.enabled = true
	actor.set_physics_process(false)
	overlay = Touch.new()
	root.add_child(overlay)
	overlay.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	overlay.player = actor
	overlay.use.connect(func() -> void: uses += 1)
	overlay.open_items.connect(func() -> void: item_opens += 1)
	overlay.throw_item.connect(func() -> void: throws += 1)
	overlay.practice.connect(func() -> void: practice_starts += 1)
	overlay.turn_furniture.connect(func(direction: float) -> void: furniture_turns.append(direction))
	overlay.pause.connect(func() -> void: pauses += 1)
	await process_frame

	var walk := Vector2(250,535)
	var look := Vector2(790,360)
	_event(0,walk)
	_drag(0,walk + Vector2(0,-73),Vector2(0,-73))
	_expect(actor.axis.y < -0.8,"first finger steers movement")
	_event(1,look)
	_drag(1,look + Vector2(45,0),Vector2(45,0))
	_expect(absf(actor.rotation.y) > 0.05 and actor.axis.y < -0.8,"independent finger pans while moving")
	_tap(2,&"crouch")
	_expect(actor.touch_low and actor.axis.y < -0.8,"third finger toggles crouch while moving")
	actor.set_physics_process(true)
	for _frame in 2: await physics_frame
	_expect(actor.crouched and is_equal_approx(actor.shape.shape.height,1.08),"player physics shrinks the real collision capsule")
	actor.set_physics_process(false)
	_fake_mouse(_point(&"crouch"),true)
	_fake_mouse(_point(&"crouch"),false)
	_expect(actor.touch_low,"synthetic mouse event cannot double-activate crouch")
	_tap(2,&"crouch")
	_expect(not actor.touch_low,"second tap stands")
	actor.set_physics_process(true)
	for _frame in 2: await physics_frame
	_expect(not actor.crouched and is_equal_approx(actor.shape.shape.height,1.76),"player physics restores the standing capsule")
	actor.set_physics_process(false)

	var run := _point(&"run")
	_event(2,run)
	_expect(actor.touch_run and actor.axis.y < -0.8,"sprint held without releasing movement")
	_event(2,run + Vector2(0,-180),false,true)
	_expect(not actor.touch_run,"canceled sprint clears outside button")
	_event(2,run)
	_event(3,run)
	_event(2,run,false)
	_expect(actor.touch_run,"releasing one of two run fingers keeps sprint")
	_event(3,run,false)
	_expect(not actor.touch_run,"last run finger releases sprint")

	_tap(2,&"jump")
	_tap(2,&"use")
	_tap(2,&"items")
	_tap(2,&"pause")
	_expect(actor.touch_jump and uses==1 and item_opens==1 and pauses==1,"all surface actions fire exactly once")
	overlay.set_items_available(true,"")
	_expect(not overlay.throw_button.visible,"throw appears only when equipped")
	overlay.set_items_available(true,"tennis")
	_tap(2,&"throw")
	_expect(throws==1 and overlay.throw_button.text=="Бросок / ловля","equipped tennis has independent touch throw/catch")
	_tap(2,&"practice")
	_expect(practice_starts==1,"tennis challenge has an independent action")
	overlay.set_furniture_active(true)
	_expect(not overlay.practice_button.visible and not overlay.throw_button.visible,"furniture only exposes relevant item controls")
	_tap(2,&"rotate_left")
	_tap(3,&"rotate_right")
	_expect(furniture_turns==[-1.0,1.0],"both turn angles send independent touch action")
	overlay.set_furniture_active(false)
	_tap(2,&"rotate_left")
	_expect(furniture_turns.size()==2 and overlay.practice_button.visible,"release restores practice and hides rotation")
	overlay.set_items_available(true,"plane")
	_expect(not overlay.practice_button.visible,"practice is contextual, never shown for the plane")
	overlay.set_items_available(false,"")
	_tap(2,&"items")
	_expect(item_opens==1 and not overlay.throw_button.visible,"hidden actions are not touched")
	var use_button := overlay.get_node("Use") as Button
	use_button.grab_focus()
	_accept(true)
	_accept(false)
	_expect(uses==2,"focused button remains keyboard-activatable")

	var mode := Mode.new()
	root.add_child(mode)
	mode.setup(root.get_camera_3d(),actor,actor.eyes,"en",false)
	mode.show_action(KEY_Q,"Mode action",func() -> void: mode_actions += 1)
	mode.enabled(KEY_Q,true)
	overlay.mode_actions = mode.action_strip
	await process_frame
	var action := mode.actions[KEY_Q] as Button
	var action_point := action.get_global_transform_with_canvas() * (action.size / 2.0)
	var yaw := actor.rotation.y
	_event(2,action_point)
	_drag(2,action_point+Vector2(22,0),Vector2(22,0))
	_event(2,action_point,false)
	_fake_mouse(action_point,true)
	_fake_mouse(action_point,false)
	_expect(mode_actions==1 and is_equal_approx(actor.rotation.y,yaw),"separate mode CanvasLayer tap activates without rotating or double fire")
	_event(2,action_point)
	_event(2,action_point,false,true)
	_expect(mode_actions==1,"canceling a mode action does not fire it")
	mode.enabled(KEY_Q,false)
	_event(2,action_point)
	_event(2,action_point,false)
	_expect(mode_actions==1,"hidden mode action never fires")
	overlay.mode_actions = null
	mode.queue_free()
	overlay.language = "en"
	_expect(use_button.text=="Use" and (overlay.get_node("Crouch") as Button).text=="Crouch","language switches button titles")
	_tap(2,&"crouch")
	_event(2,run)
	overlay.hide()
	_expect(actor.axis.is_zero_approx() and not actor.touch_run and not actor.touch_low and not actor.touch_jump,"hiding clears movement and every latched action")
	overlay.show()
	var opening := InputEventScreenTouch.new()
	opening.index = 0
	opening.pressed = true
	opening.position = walk
	overlay.capture_initial_touch(opening)
	# On a hybrid device the same first contact can be seen by both Boot
	# and this overlay. It still owns the stick exactly once.
	_event(0,walk)
	_drag(0,walk + Vector2(0,-72),Vector2(0,-72))
	_expect(actor.axis.y < -0.8,"captured first contact and finger indices reusable after reset")
	_event(0,walk,false)
	_expect(actor.axis.is_zero_approx(),"first contact releases after idempotent Boot capture")
	_event(0,walk)
	_drag(0,walk + Vector2(0,-72),Vector2(0,-72))
	overlay.player = null
	_expect(actor.axis.is_zero_approx(),"changing actor resets old input before detaching")
	overlay.queue_free()
	actor.queue_free()
	await process_frame
	print("TOUCH_INPUT ",JSON.stringify({"checks":checks,"failures":failures}))
	quit(int(failures>0))
