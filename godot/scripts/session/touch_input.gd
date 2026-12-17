extends Control
## Physical touch indices own individual actions. Emulated mouse cannot
## represent movement, camera and a held action from separate fingers.
signal use
signal pause
signal open_items
signal throw_item
signal practice
signal body_action(action: String)
signal turn_furniture(direction: float)

const Player := preload("res://scripts/actors/player.gd")
const HudSkin := preload("res://scripts/ui/hud_style.gd")
const EDGE := 20.0
const BUTTON_SIZE := Vector2(105.0, 100.0)
const BUTTON_PITCH := Vector2(116.0, 111.0)
const STICK_RADIUS := 80.0
const DISPLAY := {
	&"use": ["Действие", "Use"],
	&"jump": ["Прыжок", "Jump"],
	&"items": ["Предметы", "Items"],
	&"throw": ["Бросить", "Throw"],
	&"practice": ["Испытание", "Practice"],
	&"body_action": ["Встать", "Get up"],
	&"carry_decline": ["Отказать", "Decline"],
	&"rotate_left": ["Повернуть влево", "Turn left"],
	&"rotate_right": ["Повернуть вправо", "Turn right"],
	&"pause": ["Пауза", "Pause"],
	&"run": ["Бег", "Run"],
	&"crouch": ["Присесть", "Crouch"],
}
var player: Player:
	set(value):
		if player == value: return
		_reset()
		player = value
var language := "ru":
	set(value):
		language = value
		if is_node_ready(): _localize()
## Gameplay mode HUD lives on a separate CanvasLayer. Register its button
## container so independent fingers still work after fake mouse is suppressed.
var mode_actions: Control:
	set(value):
		if mode_actions == value: return
		if is_instance_valid(mode_actions):
			HudSkin.context_layout(mode_actions,false)
		_mode_touches.clear()
		mode_actions = value
		_layout_context()
var items_button: Button
var throw_button: Button
var practice_button: Button
var _furniture_active := false
var _body_action := ""
var _body_offer_id := -1
var _body_button: Button
var _rotate_left: Button
var _rotate_right: Button
var _held_item := ""
var _buttons: Dictionary[StringName, Button] = {}
var _action_touches: Dictionary[int, StringName] = {}
var _mode_touches: Dictionary[int, BaseButton] = {}
var _stick := -1
var _look := -1
var _origin := Vector2.ZERO
var _stick_offset := Vector2.ZERO

func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_button(&"use",0,0)
	_button(&"jump",1,0)
	items_button = _button(&"items",2,1)
	throw_button = _button(&"throw",2,0)
	throw_button.hide()
	_body_button = _button(&"body_action",2,0)
	_body_button.hide()
	_button(&"carry_decline",1,0).hide()
	practice_button = _button(&"practice",1,0,true)
	practice_button.hide()
	_rotate_right = _button(&"rotate_right",1,0,true)
	_rotate_left = _button(&"rotate_left",2,0,true)
	_rotate_right.hide()
	_rotate_left.hide()
	_button(&"pause",0,0,true)
	var run := _button(&"run",0,1)
	run.button_down.connect(_run_down)
	run.button_up.connect(_run_up)
	_button(&"crouch",1,1).toggle_mode = true
	_localize()
	visibility_changed.connect(_reset)
	visibility_changed.connect(_layout_context)
	# If native and browser focus is lost, touchcancel is not guaranteed.
	get_viewport().get_window().focus_exited.connect(_reset)

func _button(action: StringName, col: int, row: int, top := false) -> Button:
	var button := Button.new()
	button.name = String(action).capitalize().replace(" ","")
	HudSkin.button(button,20,4.0)
	add_child(button)
	button.set_anchors_preset(Control.PRESET_TOP_RIGHT if top else Control.PRESET_BOTTOM_RIGHT)
	button.offset_left = -EDGE - BUTTON_SIZE.x - col * BUTTON_PITCH.x
	button.offset_right = button.offset_left + BUTTON_SIZE.x
	button.offset_top = EDGE if top else -EDGE - BUTTON_SIZE.y - row * BUTTON_PITCH.y
	button.offset_bottom = button.offset_top + BUTTON_SIZE.y
	if action != &"run":
		button.pressed.connect(_activate.bind(action,true))
	_buttons[action] = button
	return button

func _layout_context() -> void:
	if is_instance_valid(mode_actions):
		HudSkin.context_layout(mode_actions,is_visible_in_tree())

func set_items_available(can_use: bool, held: String) -> void:
	_held_item = held if can_use else ""
	items_button.visible = can_use
	throw_button.visible = not _furniture_active and not _held_item.is_empty()
	practice_button.visible = not _furniture_active and _held_item in ["bottle","tennis","basketball"]
	_localize_throw()

func set_furniture_active(active: bool) -> void:
	if _furniture_active == active: return
	_furniture_active = active
	_rotate_left.visible = active
	_rotate_right.visible = active
	throw_button.visible = not active and not _held_item.is_empty()
	practice_button.visible = not active and _held_item in ["bottle","tennis","basketball"]

func set_body_action(action: String, offer_id := -1) -> void:
	if _body_action == action and _body_offer_id == offer_id: return
	_body_action = action
	_body_offer_id = offer_id
	for index in _action_touches.keys():
		if _action_touches[index] in [&"body_action",&"carry_decline"]: _action_touches.erase(index)
	_localize_body_action()


func _localize_body_action() -> void:
	var text := {
		"shove":["Толкнуть","Shove"], "rise":["Встать","Get up"], "down":["Встать","Get up"],
		"carry_offer":["Помочь","Offer carry"], "carry_accept":["Согласен","Accept"], "carry_cancel":["Отпустить","End carry"],
	}
	var consent := _body_action == "carry_accept"
	_buttons[&"carry_decline"].visible = consent
	_buttons[&"jump"].visible = not consent
	_body_button.visible = text.has(_body_action)
	_body_button.disabled = _body_action == "down"
	_body_button.text = text.get(_body_action,["",""])[0 if language == "ru" else 1]
	_body_button.tooltip_text = _body_button.text


func _localize_throw() -> void:
	var title: String = DISPLAY[&"throw"][1 if language == "en" else 0]
	if _held_item == "tennis": title = "Throw / catch" if language == "en" else "Бросок / ловля"
	throw_button.text = title
	throw_button.tooltip_text = title

func _localize() -> void:
	for action in _buttons:
		var title: String = DISPLAY[action][1 if language == "en" else 0]
		var button := _buttons[action]
		button.text = title
		button.tooltip_text = title
	_localize_throw()
	_localize_body_action()
	_rotate_left.text = "↶"
	_rotate_right.text = "↷"

func _reset() -> void:
	_stick = -1
	_look = -1
	_action_touches.clear()
	_mode_touches.clear()
	_stick_offset = Vector2.ZERO
	if is_instance_valid(player):
		player.axis = Vector2.ZERO
		player.touch_run = false
		player.touch_low = false
		player.touch_jump = false
	if _buttons.has(&"crouch"): _buttons[&"crouch"].set_pressed_no_signal(false)
	if is_inside_tree(): queue_redraw()

func _run_down() -> void:
	if is_instance_valid(player): player.touch_run = true

func _run_up() -> void:
	if is_instance_valid(player): player.touch_run = _action_touches.values().has(&"run")

func _activate(action: StringName, from_button := false) -> void:
	if not is_visible_in_tree() or not is_instance_valid(player): return
	match action:
		&"use": use.emit()
		&"jump": player.touch_jump = true
		&"items": open_items.emit()
		&"throw": throw_item.emit()
		&"practice": practice.emit()
		&"body_action":
			if _body_action in ["rise","shove","carry_offer","carry_accept","carry_cancel"]: body_action.emit(_body_action)
		&"carry_decline":
			if _body_action == "carry_accept": body_action.emit("carry_decline")
		&"rotate_left": turn_furniture.emit(-1.0)
		&"rotate_right": turn_furniture.emit(1.0)
		&"pause": pause.emit()
		&"crouch":
			var crouch := _buttons[&"crouch"]
			if not from_button: crouch.set_pressed_no_signal(not crouch.button_pressed)
			player.touch_low = crouch.button_pressed

## Boot can call this on the first touch which just unhid this control. Ownership
## is idempotent if the same event also reaches the normal input path.
func capture_initial_touch(event: InputEventScreenTouch) -> void:
	if event.pressed and is_visible_in_tree() and is_instance_valid(player) and _touch(event):
		get_viewport().set_input_as_handled()

func _input(event: InputEvent) -> void:
	if not is_visible_in_tree() or not is_instance_valid(player): return
	if event is InputEventScreenTouch:
		if _touch(event): get_viewport().set_input_as_handled()
	elif event is InputEventScreenDrag:
		if _drag(event): get_viewport().set_input_as_handled()
	elif event is InputEventMouse and event.device == InputEvent.DEVICE_ID_EMULATION:
		# GUI Buttons remain keyboard/mouse accessible but must not double-fire
		# when Godot also synthesizes a mouse tap for a physical touch.
		get_viewport().set_input_as_handled()

func _action_at(point: Vector2) -> StringName:
	for action in _buttons:
		var button := _buttons[action]
		if not button.is_visible_in_tree() or button.disabled: continue
		var local := button.get_global_transform_with_canvas().affine_inverse() * point
		if Rect2(Vector2.ZERO,button.size).has_point(local): return action
	return &""

func _mode_button_at(point: Vector2) -> BaseButton:
	if not is_instance_valid(mode_actions) or not mode_actions.is_visible_in_tree(): return null
	for child in mode_actions.get_children():
		var button := child as BaseButton
		if button == null or not button.is_visible_in_tree() or button.disabled: continue
		var local := button.get_global_transform_with_canvas().affine_inverse() * point
		if Rect2(Vector2.ZERO,button.size).has_point(local): return button
	return null

func _touch(event: InputEventScreenTouch) -> bool:
	var index := event.index
	if not event.pressed or event.canceled:
		if _mode_touches.has(index):
			var button := _mode_touches[index]
			_mode_touches.erase(index)
			if not event.canceled and is_instance_valid(button) and button == _mode_button_at(event.position):
				button.pressed.emit()
			return true
		if _action_touches.has(index):
			var action := _action_touches[index]
			_action_touches.erase(index)
			if action == &"run": _run_up()
			elif not event.canceled and action == _action_at(event.position): _activate(action)
			return true
		if _stick == index:
			_stick = -1
			_stick_offset = Vector2.ZERO
			player.axis = Vector2.ZERO
			queue_redraw()
			return true
		if _look == index:
			_look = -1
			return true
		return false
	if _action_touches.has(index) or _mode_touches.has(index) or _stick == index or _look == index: return true
	var mode_button := _mode_button_at(event.position)
	if mode_button != null:
		_mode_touches[index] = mode_button
		return true
	var action := _action_at(event.position)
	if action != &"":
		_action_touches[index] = action
		if action == &"run": _run_down()
		return true
	var point := get_global_transform_with_canvas().affine_inverse() * event.position
	if point.x < size.x * 0.48 and point.y > size.y * 0.42:
		if _stick == -1:
			_origin = point
			_stick = index
			_stick_offset = Vector2.ZERO
			queue_redraw()
		return true
	if _look == -1:
		_look = index
		return true
	return false

func _drag(event: InputEventScreenDrag) -> bool:
	if _action_touches.has(event.index) or _mode_touches.has(event.index): return true
	if event.index == _stick:
		var point := get_global_transform_with_canvas().affine_inverse() * event.position
		_stick_offset = (point - _origin).limit_length(STICK_RADIUS)
		var strength := _stick_offset.length() / STICK_RADIUS
		player.axis = _stick_offset.normalized() * maxf(0.0,(strength - 0.12) / 0.88)
		queue_redraw()
		return true
	if event.index == _look:
		player.look(event.screen_relative * 1.16,true)
		return true
	return false

func _draw() -> void:
	if _stick == -1: return
	draw_circle(_origin,STICK_RADIUS,Color("12181264"),true,-1,true)
	draw_arc(_origin,STICK_RADIUS,0.0,TAU,48,Color("a8b4a496"),2.0,true)
	for axis in [Vector2.UP,Vector2.DOWN,Vector2.LEFT,Vector2.RIGHT]:
		draw_line(_origin+axis*(STICK_RADIUS-8.0),_origin+axis*STICK_RADIUS,HudSkin.PAPER,2.0,true)
	var thumb := _origin + _stick_offset
	draw_circle(thumb,27.0,Color("171d1ac7"),true,-1,true)
	draw_arc(thumb,27.0,0.0,TAU,32,HudSkin.PAPER,2.0,true)
	draw_circle(thumb,3.0,HudSkin.PAPER,true,-1,true)
