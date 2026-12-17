extends RefCounted
## Shared, static gameplay UI palette. No screen treatment or per-frame theme work.
const STOCK := Color("192425")
const STOCK_FIRM := Color("2b3e3e")
const PANEL := Color("192425ef")
const SCREEN := Color("142022")
const PAPER := Color("e1e8df")
const TEXT := Color("ebe9d8")
const MUTED := Color("b4bdae")
const EDGE := Color("6e817d")
const FOCUS := Color("f1cb8d")
const SIGNAL := Color("b8d8a3")
const ERROR := Color("efad91")
const LAMP_OFF := Color("36443b")
const SANS := "res://assets/ui_archive/PlexSansCondensed-Medium.ttf"
const MONO := "res://assets/ui_archive/PlexMono-Medium.ttf"

static var _face: Font
static var _mono: Font
static var _button_boxes: Dictionary = {}


static func semibold() -> Font:
	if _face == null:
		_face = _load_face(SANS,false)
	return _face


static func mono() -> Font:
	if _mono == null:
		_mono = _load_face(MONO,true)
	return _mono


static func _load_face(path: String, readout: bool) -> Font:
	if ResourceLoader.exists(path,"Font"):
		var font := ResourceLoader.load(path,"Font") as Font
		if font != null:
			# Plex Mono has the timecode digits but lacks the station's Δ.
			# Explicit fallback is needed in browser builds without system fonts.
			var face := FontVariation.new()
			face.base_font = font
			var glyph_fallbacks: Array[Font] = [ThemeDB.fallback_font]
			if readout: glyph_fallbacks.push_front(semibold())
			face.fallbacks = glyph_fallbacks
			return face
	var fallback := FontVariation.new()
	fallback.base_font = ThemeDB.fallback_font
	fallback.variation_embolden = 0.35
	fallback.spacing_glyph = 1 if readout else 0
	return fallback


static func _box(fill: Color, border: Color, line := 1, margin := 12.0) -> StyleBoxFlat:
	var box := StyleBoxFlat.new()
	box.bg_color = fill
	box.border_color = border
	box.set_border_width_all(line)
	box.set_corner_radius_all(2)
	box.set_content_margin_all(margin)
	return box


static func slate(margin := 14.0) -> StyleBoxFlat:
	var panel := _box(PANEL,EDGE,1,margin)
	panel.border_width_bottom = 2
	return panel


static func screen(margin := 10.0) -> StyleBoxFlat:
	var glass := _box(SCREEN,Color("476363"),1,margin)
	glass.border_width_top = 2
	return glass


static func hint_panel(prefs: RefCounted, margin := 10.0) -> StyleBoxFlat:
	# A fresh style per panel; never mutate the cached button/focus theme.
	var panel := screen(margin)
	var tint := panel.bg_color
	tint.a = prefs.hud_panel_alpha()
	panel.bg_color = tint
	return panel


static func label(item: Label, px: int, color := TEXT, readout := false) -> void:
	item.mouse_filter = Control.MOUSE_FILTER_IGNORE
	item.add_theme_font_size_override("font_size",px)
	item.add_theme_color_override("font_color",color)
	item.add_theme_font_override("font",mono() if readout else semibold())


static func button(item: Button, px: int, padding := 12.0) -> void:
	if not _button_boxes.has(padding):
		_button_boxes[padding] = {
			"normal":_box(Color("223034ed"),EDGE,1,padding),
			"hover":_box(STOCK_FIRM,PAPER,1,padding),
			"pressed":_box(PAPER,FOCUS,1,padding),
			"hover_pressed":_box(FOCUS,FOCUS,1,padding),
			"disabled":_box(Color("253034ed"),Color("465149"),1,padding),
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
	item.add_theme_color_override("font_disabled_color",Color("a7b1a6"))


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
