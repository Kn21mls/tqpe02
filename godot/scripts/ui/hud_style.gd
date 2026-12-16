extends RefCounted
## Shared, static gameplay UI palette. No screen treatment or per-frame theme work.
const STOCK := Color("171a16")
const STOCK_FIRM := Color("252822")
const PANEL := Color("171a16f0")
const PAPER := Color("d9ceae")
const TEXT := Color("f2ecdb")
const MUTED := Color("c6c2ae")
const EDGE := Color("706c5e")
const OXIDE := Color("863e30")
const FOCUS := Color("e6bc83")
const ERROR := Color("ffb497")

static var _semibold: FontVariation
static var _button_boxes: Dictionary = {}


static func semibold() -> FontVariation:
	if _semibold == null:
		_semibold = FontVariation.new()
		_semibold.base_font = ThemeDB.fallback_font
		_semibold.variation_embolden = 0.45
	return _semibold


static func _box(fill: Color, border: Color, line := 1, margin := 12.0) -> StyleBoxFlat:
	var box := StyleBoxFlat.new()
	box.bg_color = fill
	box.border_color = border
	box.set_border_width_all(line)
	box.set_content_margin_all(margin)
	return box


static func slate(margin := 14.0) -> StyleBoxFlat:
	var panel := _box(PANEL,EDGE,1,margin)
	# Like a ruled edge on the paper stock, not a decorative frame.
	panel.border_color = OXIDE
	panel.border_width_left = 3
	return panel


static func label(item: Label, px: int, color := TEXT, weight := false) -> void:
	item.mouse_filter = Control.MOUSE_FILTER_IGNORE
	item.add_theme_font_size_override("font_size",px)
	item.add_theme_color_override("font_color",color)
	if weight:
		item.add_theme_font_override("font",semibold())


static func button(item: Button, px: int, padding := 12.0) -> void:
	if not _button_boxes.has(padding):
		_button_boxes[padding] = {
			"normal":_box(Color("171a16e8"),EDGE,1,padding),
			"hover":_box(STOCK_FIRM,PAPER,1,padding),
			"pressed":_box(PAPER,FOCUS,1,padding),
			"hover_pressed":_box(FOCUS,FOCUS,1,padding),
			"disabled":_box(Color("20221dd9"),Color("514d41"),1,padding),
			"focus":_box(Color.TRANSPARENT,FOCUS,2,0.0),
		}
	var styles: Dictionary = _button_boxes[padding]
	for key: String in styles:
		item.add_theme_stylebox_override(key,styles[key])
	item.add_theme_font_override("font",semibold())
	item.add_theme_font_size_override("font_size",px)
	item.add_theme_color_override("font_color",TEXT)
	item.add_theme_color_override("font_hover_color",TEXT)
	item.add_theme_color_override("font_focus_color",TEXT)
	item.add_theme_color_override("font_pressed_color",STOCK)
	item.add_theme_color_override("font_hover_pressed_color",STOCK)
	item.add_theme_color_override("font_disabled_color",Color("a9a590"))


static func context_layout(strip: Control, touch: bool) -> void:
	strip.set_anchors_and_offsets_preset(Control.PRESET_TOP_RIGHT if touch else Control.PRESET_CENTER_RIGHT)
	strip.grow_horizontal = Control.GROW_DIRECTION_BEGIN
	strip.grow_vertical = Control.GROW_DIRECTION_END if touch else Control.GROW_DIRECTION_BOTH
	# Touch actions live left of Pause and above the lower-right movement
	# buttons; the gesture picker still uses each button's actual rectangle.
	strip.offset_left = -137.0 if touch else -20.0
	strip.offset_right = strip.offset_left
	strip.offset_top = 20.0 if touch else 0.0
	strip.offset_bottom = strip.offset_top
	strip.add_theme_constant_override("separation",6)
	for child in strip.get_children():
		if child is Button:
			child.custom_minimum_size = Vector2(166.0,88.0 if touch else 44.0)
