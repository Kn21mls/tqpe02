extends RefCounted

const DEEP_SHADOW := Color("080d0e")
const FIELD := Color("151e1f")
const TEXT := Color("e7e5dd")
const MUTED := Color("b4bbb9")
const SELECTED := Color("ff625d")
const PRESSED := Color("ffd0c9")
const ERROR := Color("ffaea0")
const DISABLED := Color("919c9a")
const DEPTH := Color("102c2a")
const GLOW := Color("542335")
const FOCUS := Color("e7e5dd")

const SIZE_HEADING := 40
const SIZE_SELECTED := 37
const SIZE_MODE := 31
const SIZE_SUBTITLE := 23
const SIZE_TEXT := 19
const SIZE_ACTION := 18
const SIZE_CAPTION := 17
const SIZE_HINT := 16
const SIZE_NUMBER := 26

const PIXEL_FONT := preload("res://assets/ui/fonts/PixelifySans[wght].ttf")
const TEXT_FONT := preload("res://assets/ui/fonts/GolosText[wght].ttf")
const WGHT_TAG := 0x77676874
const ACTION_PAD_X := 14.0
const ACTION_PAD_Y := 4.0

static var _shared: Theme

static func build() -> Theme:
	if _shared == null:
		_shared = _make_theme()
	return _shared

static func action_width(value: String, variation: StringName = &"TextAction") -> float:
	var theme := build()
	var font := theme.get_font(&"font", variation) as Font
	var font_size := theme.get_font_size(&"font_size", variation)
	return ceilf(font.get_string_size(value, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size).x) + ACTION_PAD_X * 2.0

static func _make_font(base: Font, fallback: Font, weight: int) -> FontVariation:
	var font := FontVariation.new()
	font.base_font = base
	var chain: Array[Font] = [fallback]
	if fallback != ThemeDB.fallback_font:
		chain.append(ThemeDB.fallback_font)
	font.fallbacks = chain
	font.variation_opentype = {WGHT_TAG: weight}
	return font

static func _action_box(background: Color) -> StyleBoxFlat:
	var box := StyleBoxFlat.new()
	box.bg_color = background
	box.draw_center = background.a > 0.0
	box.content_margin_left = ACTION_PAD_X
	box.content_margin_right = ACTION_PAD_X
	box.content_margin_top = ACTION_PAD_Y
	box.content_margin_bottom = ACTION_PAD_Y
	return box

static func _focus_rule() -> StyleBoxFlat:
	var box := StyleBoxFlat.new()
	box.draw_center = false
	box.border_color = FOCUS
	box.border_width_bottom = 2
	box.expand_margin_bottom = 2.0
	return box

static func _make_theme() -> Theme:
	var theme := Theme.new()
	var heading_font := _make_font(PIXEL_FONT, TEXT_FONT, 700)
	var action_font := _make_font(TEXT_FONT, ThemeDB.fallback_font, 500)
	theme.default_font = action_font
	theme.default_font_size = SIZE_TEXT
	theme.set_color(&"font_color", &"Label", TEXT)
	theme.set_color(&"font_shadow_color", &"Label", Color(0, 0, 0, 0))
	theme.set_constant(&"shadow_offset_x", &"Label", 0)
	theme.set_constant(&"shadow_offset_y", &"Label", 0)

	theme.set_type_variation(&"Heading", &"Label")
	theme.set_font(&"font", &"Heading", heading_font)
	theme.set_font_size(&"font_size", &"Heading", SIZE_HEADING)
	theme.set_color(&"font_color", &"Heading", TEXT)
	theme.set_color(&"font_shadow_color", &"Heading", Color(0, 0, 0, 0))
	theme.set_constant(&"shadow_offset_x", &"Heading", 0)
	theme.set_constant(&"shadow_offset_y", &"Heading", 0)

	theme.set_type_variation(&"Caption", &"Label")
	theme.set_font(&"font", &"Caption", action_font)
	theme.set_font_size(&"font_size", &"Caption", SIZE_CAPTION)
	theme.set_color(&"font_color", &"Caption", MUTED)

	theme.set_type_variation(&"Hint", &"Label")
	theme.set_font(&"font", &"Hint", action_font)
	theme.set_font_size(&"font_size", &"Hint", SIZE_HINT)
	theme.set_color(&"font_color", &"Hint", MUTED)

	theme.set_type_variation(&"TextAction", &"Button")
	theme.set_font(&"font", &"TextAction", action_font)
	theme.set_font_size(&"font_size", &"TextAction", SIZE_ACTION)
	theme.set_color(&"font_color", &"TextAction", MUTED)
	theme.set_color(&"font_hover_color", &"TextAction", TEXT)
	theme.set_color(&"font_focus_color", &"TextAction", TEXT)
	theme.set_color(&"font_pressed_color", &"TextAction", PRESSED)
	theme.set_color(&"font_hover_pressed_color", &"TextAction", PRESSED)
	theme.set_color(&"font_disabled_color", &"TextAction", DISABLED)
	theme.set_stylebox(&"normal", &"TextAction", _action_box(Color(0, 0, 0, 0)))
	theme.set_stylebox(&"hover", &"TextAction", _action_box(FIELD))
	theme.set_stylebox(&"pressed", &"TextAction", _action_box(Color(PRESSED, 0.14)))
	theme.set_stylebox(&"hover_pressed", &"TextAction", _action_box(Color(PRESSED, 0.18)))
	theme.set_stylebox(&"disabled", &"TextAction", _action_box(Color(0, 0, 0, 0)))
	theme.set_stylebox(&"focus", &"TextAction", _focus_rule())
	return theme
