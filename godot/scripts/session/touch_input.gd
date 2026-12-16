extends Control
signal use
signal pause
signal paper
var paper_button: Button

const Player := preload("res://scripts/actors/player.gd")
var player: Player
var _stick := -1
var _look := -1
var _origin := Vector2.ZERO

func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_button("E",Vector2(-115,-113),func() -> void: use.emit())
	_button("↑",Vector2(-226,-113),func() -> void:
		if is_instance_valid(player): player.touch_jump = true)
	paper_button = _button("P",Vector2(-216,-215),func() -> void: paper.emit())
	_button("‖",Vector2(-115,21),func() -> void: pause.emit(),true)
	var run := _button("»",Vector2(-115,-215),func() -> void: pass)
	run.button_down.connect(func() -> void:
		if is_instance_valid(player): player.touch_run = true)
	run.button_up.connect(func() -> void:
		if is_instance_valid(player): player.touch_run = false)
	visibility_changed.connect(_reset)

func _button(title: String, at: Vector2, callback: Callable, top := false) -> Button:
	var button := Button.new()
	button.text = title
	button.add_theme_font_size_override("font_size",27)
	add_child(button)
	button.set_anchors_preset(Control.PRESET_TOP_RIGHT if top else Control.PRESET_BOTTOM_RIGHT)
	button.offset_left = at.x
	button.offset_top = at.y
	button.offset_right = at.x+82
	button.offset_bottom = at.y+79
	button.pressed.connect(callback)
	return button

func _reset() -> void:
	_stick = -1
	_look = -1
	if is_instance_valid(player): player.axis = Vector2.ZERO

func _unhandled_input(event: InputEvent) -> void:
	if not is_visible_in_tree() or not is_instance_valid(player): return
	if event is InputEventScreenTouch:
		if not event.pressed:
			if _stick == event.index:
				_stick = -1
				player.axis = Vector2.ZERO
			if _look == event.index: _look = -1
		elif event.position.x < size.x * 0.48 and event.position.y > size.y * 0.42 and _stick < 0:
			_origin = event.position
			_stick = event.index
		elif _look < 0: _look = event.index
	elif event is InputEventScreenDrag:
		if event.index == _stick: player.axis = ((event.position-_origin)/80.0).limit_length()
		elif event.index == _look: player.look(event.screen_relative * 1.16)
