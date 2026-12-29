extends Control

const NisTheme := preload("res://scripts/ui/nis_theme.gd")
const SHADE := preload("res://shaders/shade.gdshader")
const SAFE_LEFT := 112
const SAFE_RIGHT := 112
const SAFE_TOP := 64
const SAFE_BOTTOM := 36
const COLUMN_WIDTH := 580.0
const SAFE_FIELD_WIDTH := 900.0
const ACTION_HEIGHT := 44.0

static var _field_texture: GradientTexture2D

var context: Label
var heading: Label
var body: Label
var actions: VBoxContainer
var status: Label

func _init(theme: Theme, depth := 1.45) -> void:
	name = "Scaffold"
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	self.theme = theme

	var backdrop := ColorRect.new()
	backdrop.name = "Backdrop"
	backdrop.color = Color("080d0e")
	backdrop.mouse_filter = Control.MOUSE_FILTER_IGNORE
	backdrop.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var material := ShaderMaterial.new()
	material.shader = SHADE
	material.set_shader_parameter("depth", depth)
	backdrop.material = material
	add_child(backdrop)

	var field := TextureRect.new()
	field.name = "SafeField"
	field.texture = _safe_field_texture()
	field.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	field.stretch_mode = TextureRect.STRETCH_SCALE
	field.mouse_filter = Control.MOUSE_FILTER_IGNORE
	field.anchor_left = 0.0
	field.anchor_top = 0.0
	field.anchor_right = 0.0
	field.anchor_bottom = 1.0
	field.offset_left = 0.0
	field.offset_top = 0.0
	field.offset_right = SAFE_FIELD_WIDTH
	field.offset_bottom = 0.0
	add_child(field)

	var safe := MarginContainer.new()
	safe.name = "SafeMargin"
	safe.mouse_filter = Control.MOUSE_FILTER_IGNORE
	safe.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	safe.add_theme_constant_override("margin_left", SAFE_LEFT)
	safe.add_theme_constant_override("margin_right", SAFE_RIGHT)
	safe.add_theme_constant_override("margin_top", SAFE_TOP)
	safe.add_theme_constant_override("margin_bottom", SAFE_BOTTOM)
	add_child(safe)

	var column := VBoxContainer.new()
	column.name = "Column"
	column.mouse_filter = Control.MOUSE_FILTER_IGNORE
	column.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	column.size_flags_vertical = Control.SIZE_EXPAND_FILL
	column.custom_minimum_size = Vector2(COLUMN_WIDTH, 0.0)
	column.add_theme_constant_override("separation", 0)
	safe.add_child(column)

	var header := VBoxContainer.new()
	header.name = "HeaderStack"
	header.mouse_filter = Control.MOUSE_FILTER_IGNORE
	header.add_theme_constant_override("separation", 6)
	column.add_child(header)

	context = _label(&"Caption")
	context.name = "Context"
	context.custom_minimum_size = Vector2(0.0, 26.0)
	header.add_child(context)

	heading = _label(&"Heading")
	heading.name = "Heading"
	heading.custom_minimum_size = Vector2(0.0, 56.0)
	header.add_child(heading)

	column.add_child(_spacer(14.0))

	body = _label(&"")
	body.name = "Body"
	body.vertical_alignment = VERTICAL_ALIGNMENT_TOP
	column.add_child(body)

	column.add_child(_spacer(26.0))

	actions = VBoxContainer.new()
	actions.name = "Actions"
	actions.mouse_filter = Control.MOUSE_FILTER_IGNORE
	actions.add_theme_constant_override("separation", 10)
	column.add_child(actions)

	var flexible := _spacer(0.0)
	flexible.name = "Flex"
	flexible.size_flags_vertical = Control.SIZE_EXPAND_FILL
	column.add_child(flexible)

	status = _label(&"Hint")
	status.name = "Status"
	status.custom_minimum_size = Vector2(0.0, 24.0)
	status.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	column.add_child(status)

func set_context(value: String) -> void:
	context.text = value
	context.visible = not value.is_empty()

func set_heading(value: String) -> void:
	heading.text = value

func set_body(value: String) -> void:
	body.text = value
	body.visible = not value.is_empty()

func set_status(value: String) -> void:
	status.text = value
	status.visible = not value.is_empty()

func add_action(value: String, id: StringName) -> Button:
	var button := Button.new()
	button.name = id
	button.text = value
	button.alignment = HORIZONTAL_ALIGNMENT_LEFT
	button.theme_type_variation = &"TextAction"
	button.focus_mode = Control.FOCUS_ALL
	button.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	button.custom_minimum_size = Vector2(NisTheme.action_width(value), ACTION_HEIGHT)
	actions.add_child(button)
	return button

func _label(variation: StringName) -> Label:
	var item := Label.new()
	item.mouse_filter = Control.MOUSE_FILTER_IGNORE
	item.theme_type_variation = variation
	item.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	item.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	return item

func _spacer(height: float) -> Control:
	var item := Control.new()
	item.mouse_filter = Control.MOUSE_FILTER_IGNORE
	item.custom_minimum_size = Vector2(0.0, height)
	return item

static func _safe_field_texture() -> GradientTexture2D:
	if _field_texture == null:
		var gradient := Gradient.new()
		gradient.offsets = PackedFloat32Array([0.0, 0.62, 0.85, 1.0])
		gradient.colors = PackedColorArray([
			Color(NisTheme.DEEP_SHADOW, 0.95),
			Color(NisTheme.DEEP_SHADOW, 0.90),
			Color(NisTheme.DEEP_SHADOW, 0.84),
			Color(NisTheme.DEEP_SHADOW, 0.0),
		])
		_field_texture = GradientTexture2D.new()
		_field_texture.gradient = gradient
		_field_texture.width = 512
		_field_texture.height = 8
		_field_texture.fill_from = Vector2(0.0, 0.0)
		_field_texture.fill_to = Vector2(1.0, 0.0)
	return _field_texture
