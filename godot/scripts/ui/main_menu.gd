extends Control
signal action(id: String)

const LocalProgress := preload("res://scripts/session/local_progress.gd")
const Preferences := preload("res://scripts/ui/preferences.gd")
const MODES := ["free","hunt","chaos","seek","operators"]
const RU := ["Свободная игра","Охота Дежурного","Школьный хаос","Прятки","Операторы"]
const EN := ["Free play","Hall Monitor Hunt","School Chaos","Hide and Seek","Operators"]
const DARK := Color("192425")
const INK := Color("f0f0e7")
const SOFT_INK := Color("b2b2a8")
const STOCK := Color("142022")
const MILK := Color("f1efe7")
const FAINT := Color("d9d9d2")
const RULE := Color("6e817d")
const PAPER_RULE := Color("415454")
const STAMP := Color("f1cb8d")
const DOCUMENT := Color("192425")
const SCREEN := Color("142022")
const LCD := Color("e1e8df")
const REGULAR_PATH := "res://assets/ui_archive/PlexSansCondensed-Medium.ttf"
const DISPLAY_PATH := "res://assets/ui_archive/PlexMono-Medium.ttf"

var prefs: Preferences
var selected := 0
var page := ""
var name_field: LineEdit
var invite: LineEdit
var address: LineEdit
var room_host := ""
var _nick := ""
var _invite := ""
var _font: Font
var _display: Font
var _meta: FontVariation
var _scroll: ScrollContainer
var _surface: Control
var _section: Label
var _index_heading: Label
var _mark: FontVariation
var _placard := Rect2()
var _utility_area := Rect2()
var _mode_area := Rect2()
var _legacy: Button
var _go: Button
var _how: Button
var _rows: Array[Button] = []
var _tools: Array[Button] = []
var _row_rects: Array[Rect2] = []
var _action_area := Rect2()
var _main_layout_queued := false
var _unit := 1.0
var _sheet: PanelContainer
var _body: VBoxContainer
var _status: Label
var _message: Label
var _loading_title: Label
var _values: Dictionary[String, Label] = {}
var _movement_buttons: Array[Button] = []
var capture_movement_slot := -1
var _notice: Label
var _mode_help: Label
var _mode_meta: Label
var _monitor: PanelContainer

func _ready() -> void:
	_font = ResourceLoader.load(REGULAR_PATH) as Font if ResourceLoader.exists(REGULAR_PATH) else ThemeDB.fallback_font
	_display = ResourceLoader.load(DISPLAY_PATH) as Font if ResourceLoader.exists(DISPLAY_PATH) else ThemeDB.fallback_font
	if _font != ThemeDB.fallback_font: _font.fallbacks.assign([ThemeDB.fallback_font])
	if _display != ThemeDB.fallback_font: _display.fallbacks.assign([_font,ThemeDB.fallback_font])
	_meta = FontVariation.new()
	_meta.base_font = _display
	_meta.spacing_glyph = 1
	_mark = FontVariation.new()
	_mark.base_font = _font
	_mark.variation_embolden = 0.8
	_mark.spacing_glyph = 1
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	resized.connect(_queue_layout)
	get_window().size_changed.connect(_queue_layout)

func tr2(ru: String, en: String) -> String:
	return en if prefs.lang == "en" else ru

func title() -> String:
	return (EN if prefs.lang == "en" else RU)[selected]

func _reset(next: String) -> void:
	if is_instance_valid(name_field):
		_nick = name_field.text
		_invite = invite.text
		room_host = address.text
	name_field = null
	invite = null
	address = null
	_rows.clear()
	_tools.clear()
	_values.clear()
	_movement_buttons.clear()
	capture_movement_slot = -1
	_status = null
	_message = null
	_loading_title = null
	_notice = null
	_mode_help = null
	_mode_meta = null
	_monitor = null
	_scroll = null
	_surface = null
	_sheet = null
	_body = null
	_legacy = null
	_go = null
	page = next
	for child in get_children():
		remove_child(child)
		child.queue_free()
	show()

func _viewport_scroll() -> void:
	_scroll = ScrollContainer.new()
	_scroll.name = "ArchiveScroll"
	_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	_scroll.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_SHOW_NEVER
	_scroll.follow_focus = true
	add_child(_scroll)
	_scroll.set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	_surface = Control.new()
	_surface.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_scroll.add_child(_surface)

func _label(text: String, pixels: int, color: Color, kind := "regular") -> Label:
	var item := Label.new()
	item.mouse_filter = Control.MOUSE_FILTER_IGNORE
	item.text = text
	item.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	item.add_theme_font_override("font", _display if kind == "display" else (_meta if kind == "meta" else _font))
	item.set_meta("archive_px", pixels)
	item.add_theme_font_size_override("font_size", pixels)
	item.add_theme_color_override("font_color", color)
	return item

func _box(fill: Color, edge: Color, left: int, bottom: int, pad := 12) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = fill
	style.border_color = edge
	style.border_width_left = left
	style.border_width_bottom = bottom
	style.content_margin_left = pad
	style.content_margin_right = pad
	style.content_margin_top = 5
	style.content_margin_bottom = 5
	style.anti_aliasing = false
	return style

func _skin(item: Button, kind: String, active := false) -> void:
	var color := INK
	var over := Color.WHITE
	var base := Color.TRANSPARENT
	var pressed := Color("3b4e4e")
	var hover := Color(1.0,1.0,1.0,.09)
	var accent := STAMP
	var edge := Color.TRANSPARENT
	var edge_width := 0
	var pad := 9
	if kind == "rail":
		color = Color("fff2ce") if active else FAINT
		edge = Color("526563")
		edge_width = 1
		pad = roundi(43.0 * _unit)
	elif kind == "chapter":
		color = DARK
		over = DARK
		base = Color("e0e4d1")
		hover = STAMP
		pressed = Color("c4cabb")
		pad = roundi(12.0 * _unit)
	elif kind == "ink":
		base = Color("344949")
		hover = Color("435c5b")
		edge = RULE
		edge_width = 1
	elif kind == "ghost":
		color = FAINT
		pad = 3
	else:
		edge = RULE
		edge_width = 1
	item.add_theme_stylebox_override("normal", _box(base,edge,0,edge_width,pad))
	item.add_theme_stylebox_override("hover", _box(hover,edge,0,edge_width,pad))
	item.add_theme_stylebox_override("pressed", _box(pressed,edge,0,edge_width,pad))
	item.add_theme_stylebox_override("disabled", _box(Color.TRANSPARENT,edge,0,edge_width,pad))
	var focus := _box(Color.TRANSPARENT,accent,1,1,pad)
	var stroke := maxi(1,roundi(_unit))
	focus.set_border_width_all(stroke)
	item.add_theme_stylebox_override("focus",focus)
	item.add_theme_color_override("font_color",color)
	item.add_theme_color_override("font_focus_color",color)
	item.add_theme_color_override("font_hover_color",over)
	item.add_theme_color_override("font_pressed_color",DARK if kind == "chapter" else MILK)
	item.add_theme_color_override("font_disabled_color",SOFT_INK)
	item.add_theme_color_override("font_shadow_color",Color.TRANSPARENT if kind == "chapter" else Color(0,0,0,.64))
	item.add_theme_constant_override("shadow_offset_y",1)

func _button(text: String, id: String, pixels: int, kind: String, parent: Node) -> Button:
	var item := Button.new()
	item.name = id
	item.text = text
	item.alignment = HORIZONTAL_ALIGNMENT_LEFT
	item.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	item.clip_text = true
	item.add_theme_font_override("font", _font)
	item.set_meta("archive_px", pixels)
	item.add_theme_font_size_override("font_size", pixels)
	_skin(item,kind)
	item.pressed.connect(_pressed.bind(id))
	parent.add_child(item)
	return item

func _pressed(id: String) -> void:
	if id.begins_with("select_"):
		choose(int(id.get_slice("_",1)))
		return
	action.emit(id)

func choose(index: int) -> void:
	selected = posmod(index, MODES.size())
	if page == "main" and _rows.size() == MODES.size():
		_update_selection()
	action.emit("view")

func focus_selected() -> void:
	if page == "main" and _rows.size() == MODES.size(): _rows[selected].grab_focus()

func focus_mode() -> void:
	focus_selected()

func accepts_play_shortcut() -> bool:
	var owner := get_viewport().gui_get_focus_owner()
	return page == "main" and (owner == null or owner in _rows)

func _main_label(text: String, pixels: int, ink: Color, kind := "regular") -> Label:
	var item := _label(text,pixels,ink,kind)
	_surface.add_child(item)
	return item

func main() -> void:
	_reset("main")
	_viewport_scroll()
	_surface.draw.connect(_draw_chapters)
	_section = _main_label("NIS FILES",58,MILK)
	_section.add_theme_font_override("font",_mark)
	_index_heading = _main_label(tr2("РЕЖИМ ИГРЫ","GAME MODE"),13,STAMP,"meta")
	for i in MODES.size():
		var title_text: String = (EN if prefs.lang == "en" else RU)[i]
		var line := _button(title_text,"select_%d" % i,21,"rail",_surface)
		line.tooltip_text = title_text
		_rows.append(line)
	_go = _button("","play",23,"chapter",_surface)
	_how = _button(tr2("Как играть","How to play"),"info",16,"ghost",_surface)
	_make_mode_monitor()
	for pair in [
		["look",tr2("Осмотреться","Look around")], ["rooms",tr2("Комнаты","Rooms")],
		["options",tr2("Настройки","Settings")], ["language",tr2("EN","RU")], ["full","[ ]"]
	]:
		_tools.append(_button(pair[1],pair[0],15,"ghost",_surface))
	_tools[0].tooltip_text = tr2("Осмотреться","Look around")
	_tools[3].tooltip_text = tr2("English","Русский")
	_tools[4].tooltip_text = tr2("На весь экран","Full screen")
	if OS.has_feature("web"):
		_legacy = _button(tr2("Старая сетевая версия","Classic online version"),"legacy",14,"ghost",_surface)
	var focus: Array[Control] = []
	focus.assign(_rows)
	focus.append(_go)
	focus.append(_how)
	focus.append_array(_tools)
	if _legacy: focus.append(_legacy)
	_focus_chain(focus)
	_update_selection()
	_layout_main()
	_queue_layout()
	action.emit("view")

func _focus_chain(items: Array[Control]) -> void:
	for i in items.size():
		var item := items[i]
		item.focus_previous = item.get_path_to(items[posmod(i-1,items.size())])
		item.focus_next = item.get_path_to(items[(i+1)%items.size()])

func _console_shell(padding := 19) -> StyleBoxFlat:
	var shell := _box(DOCUMENT,RULE,1,1,padding)
	shell.border_width_top = 4
	shell.border_width_right = 1
	shell.shadow_color = Color(0.01,0.014,0.011,.55)
	shell.shadow_size = 7
	shell.shadow_offset = Vector2(2,5)
	shell.content_margin_top = padding
	shell.content_margin_bottom = padding
	return shell

func _display_well(padding := 12) -> StyleBoxFlat:
	var well := _box(SCREEN,Color("#476363"),3,0,padding)
	well.content_margin_top = 7
	well.content_margin_bottom = 7
	return well

func _make_mode_monitor() -> void:
	_monitor = PanelContainer.new()
	_monitor.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_monitor.add_theme_stylebox_override("panel",_display_well(13))
	_surface.add_child(_monitor)
	var feed := VBoxContainer.new()
	feed.mouse_filter = Control.MOUSE_FILTER_IGNORE
	feed.add_theme_constant_override("separation",4)
	_monitor.add_child(feed)
	_mode_meta = _label("",12,STAMP,"meta")
	feed.add_child(_mode_meta)
	_mode_help = _label("",17,LCD)
	_mode_help.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	feed.add_child(_mode_help)

func _update_selection() -> void:
	_mode_meta.text = [tr2("ОДИНОЧНАЯ ИГРА","SOLO"),tr2("СОЛО / СЕТЬ","SOLO / ONLINE"),tr2("СЕТЕВАЯ ИГРА","ONLINE")][mini(selected,2)]
	var ru := ["Исследуй школу без таймера.","Почини три щитка, не попадаясь Дежурному.","Доставь предмет в зону команды.","Найди укрытие до начала поиска.","Сними эпизод и посмотри запись в 305-м."]
	var en := ["Explore the school without a timer.","Repair three breakers without getting caught.","Deliver an item to your team's zone.","Find cover before the search starts.","Film an incident and replay it in Room 305."]
	_mode_help.text = (en if prefs.lang == "en" else ru)[selected]
	_go.text = [
		tr2("Войти в школу","Enter school"),
		tr2("Играть","Play"),
		tr2("В комнату","Open lobby"),
	][mini(selected,2)] + "  ›"
	for i in _rows.size(): _skin(_rows[i],"rail",i == selected)
	_surface.queue_redraw()

func _queue_layout() -> void:
	if _main_layout_queued: return
	_main_layout_queued = true
	_layout.call_deferred()

func _layout() -> void:
	_main_layout_queued = false
	if page == "main": _layout_main()
	elif is_instance_valid(_sheet): _layout_doc()

func _place(control: Control, rect: Rect2) -> void:
	control.position = rect.position * _unit
	control.size = rect.size * _unit

func _pixel_scale() -> float:
	if DisplayServer.get_name() == "headless": return 1.0
	var pixels := get_viewport().get_stretch_transform().get_scale().x
	if OS.has_feature("web"):
		var browser := JavaScriptBridge.get_interface("window")
		if browser != null and float(browser.devicePixelRatio) > 0.0:
			pixels /= float(browser.devicePixelRatio)
	return maxf(.15,pixels)

func _insets() -> Vector4:
	if OS.has_feature("web"):
		var doc := JavaScriptBridge.get_interface("document")
		var browser := JavaScriptBridge.get_interface("window")
		var canvas: Variant = doc.querySelector("canvas") if doc != null else null
		if canvas != null and browser != null:
			var css: Variant = browser.getComputedStyle(canvas)
			return Vector4(str(css.getPropertyValue("--nis-safe-left")).to_float(),
				str(css.getPropertyValue("--nis-safe-top")).to_float(),
				str(css.getPropertyValue("--nis-safe-right")).to_float(),
				str(css.getPropertyValue("--nis-safe-bottom")).to_float()) / _pixel_scale()
		return Vector4.ZERO
	if not OS.has_feature("mobile"): return Vector4.ZERO
	var screen := DisplayServer.screen_get_size()
	var safe := DisplayServer.get_display_safe_area()
	if safe.size.x <= 0 or safe.size.y <= 0: return Vector4.ZERO
	return Vector4(maxf(0,safe.position.x),maxf(0,safe.position.y),
		maxf(0,screen.x-safe.end.x),maxf(0,screen.y-safe.end.y)) / _pixel_scale()

func _scale_tree(item: Control) -> void:
	if item.has_meta("archive_px"):
		item.add_theme_font_size_override("font_size",roundi(float(item.get_meta("archive_px"))*_unit))
	if item.has_meta("archive_min"):
		item.custom_minimum_size = (item.get_meta("archive_min") as Vector2) * _unit
	for child in item.get_children():
		if child is Control: _scale_tree(child)

func _layout_main() -> void:
	if not is_instance_valid(_surface) or size.x < 1 or size.y < 1: return
	_unit = maxf(1.0,1.0/_pixel_scale())
	_scale_tree(_surface)
	var view := size / _unit
	var safe := _insets() / _unit
	var gutter := clampf(view.x*.031,12.0,44.0)
	var left := gutter + safe.x
	var right := view.x - gutter - safe.z
	var width := maxf(1.0,right-left)
	var top := maxf(12.0,gutter*.62) + safe.y
	var narrow := width < 590.0
	var low := view.y < 580.0 and not narrow
	var board_w := width if narrow else minf(382.0,width*.43)
	var tool_sizes := [110.0,81.0,99.0,48.0,48.0]
	var tools_w := minf(width,386.0)
	var tools_x := left if narrow else right-tools_w
	var tool_y := top if narrow or low else top+6.0
	_utility_area = Rect2(tools_x,tool_y,tools_w,46.0)
	var tight_tools := tools_w < 354.0
	var quick_w := maxf(44.0,48.0*tools_w/386.0)
	_tools[0].text = tr2("Обзор","Look") if tight_tools else _tools[0].tooltip_text
	for i in _tools.size():
		var w: float = quick_w if i >= 3 else tool_sizes[i] * maxf(1.0,tools_w-2.0*quick_w) / 290.0
		_tools[i].alignment = HORIZONTAL_ALIGNMENT_CENTER
		_tools[i].add_theme_font_size_override("font_size",roundi((13.0 if tight_tools else clampf(w*.20,13.0,16.0))*_unit))
		_place(_tools[i],Rect2(tools_x,tool_y,w,46.0))
		tools_x += w
	if width >= 830.0 and view.y >= 570.0:
		_layout_receiver(Rect2(left,0.0,width,view.y-safe.w),safe.w)
		return
	var board_y := top
	if narrow:
		# Leave a window onto the school above the controls on tall phones.
		board_y = tool_y + 55.0 + clampf(view.y-670.0-safe.y-safe.w,0.0,158.0)
	var pad := 15.0 if board_w < 290.0 else 23.0
	var inner := maxf(1.0,board_w-pad*2.0)
	var bx := left + pad
	var by := board_y + (9.0 if low else 15.0)
	_section.add_theme_font_size_override("font_size",roundi((34.0 if low else (43.0 if board_w < 300.0 else 58.0))*_unit))
	_place(_section,Rect2(bx,by,inner,40.0 if low else 61.0))
	by += 39.0 if low else 64.0
	_place(_index_heading,Rect2(bx,by,inner,21.0))
	by += 22.0
	_row_rects.clear()
	for i in _rows.size():
		_place_mode(i,Rect2(bx,by+i*44.0,inner,44.0),21.0)
	var rows_end := by + 44.0*MODES.size()
	by = rows_end + (7.0 if low else 12.0)
	var ax := bx
	var action_w := inner
	if low:
		# A rotated phone uses a two-column composition with real touch targets.
		ax = right - minf(320.0,width-board_w-18.0)
		action_w = right-ax
		by = maxf(_utility_area.end.y+12.0,view.y-235.0-safe.w)
	_placard = Rect2(left,board_y,board_w,0.0)
	_mode_area = Rect2(ax,by,action_w,74.0)
	_monitor.visible = true
	_place(_monitor,_mode_area)
	by += 79.0
	_go.add_theme_font_size_override("font_size",roundi(23.0*_unit))
	_place(_go,Rect2(ax,by,action_w,48.0))
	_place(_how,Rect2(ax,by+48.0,action_w,44.0))
	_action_area = Rect2(_mode_area.position,Vector2(action_w,171.0))
	by += 92.0
	if is_instance_valid(_legacy):
		if narrow or low:
			_place(_legacy,Rect2(ax,by,action_w,44.0))
			by += 44.0
		else:
			_place(_legacy,Rect2(right-207.0,view.y-safe.w-59.0,207.0,44.0))
	_placard.size.y = (rows_end if low else by) - board_y + 13.0
	var height := maxf(view.y,maxf(_placard.end.y,by)+safe.w+12.0)
	_surface.custom_minimum_size = Vector2(size.x,height*_unit)
	_surface.size = _surface.custom_minimum_size
	_surface.queue_redraw()

func _place_mode(index: int, rect: Rect2, font_size: float) -> void:
	_row_rects.append(rect)
	_skin(_rows[index],"rail",index == selected)
	_rows[index].add_theme_font_size_override("font_size",roundi(font_size*_unit))
	_place(_rows[index],rect)

func _layout_receiver(area: Rect2, safe_bottom: float) -> void:
	# Wide desktop furniture: a single low video receiver with a left status
	# readout, three channels per line, and the actual scene above it.
	var cols := 3 if area.size.x >= 1000.0 else 2
	var rows := ceili(float(MODES.size())/float(cols))
	var height := 199.0 if cols == 3 else 243.0
	var x := area.position.x+18.0
	var y := area.end.y-height-20.0
	var left_width := clampf(area.size.x*.265,231.0,319.0)
	var right_x := x+left_width+19.0
	var channel_w := (area.end.x-right_x-18.0-8.0*(cols-1))/float(cols)
	_placard = Rect2(area.position.x,y,area.size.x,height)
	_section.add_theme_font_size_override("font_size",roundi(57.0*_unit))
	_place(_section,Rect2(x,y+15.0,left_width,61.0))
	_mode_area = Rect2(x,y+83.0,left_width,71.0)
	_monitor.visible = true
	_place(_monitor,_mode_area)
	if is_instance_valid(_legacy):
		_place(_legacy,Rect2(x,y+height-49.0,left_width,44.0))
	_place(_index_heading,Rect2(right_x,y+13.0,160.0,21.0))
	_row_rects.clear()
	for i in _rows.size():
		_place_mode(i,Rect2(right_x+float(i%cols)*(channel_w+8.0),y+36.0+floorf(float(i)/float(cols))*48.0,channel_w,44.0),
			19.0 if channel_w < 230.0 else 21.0)
	var command_y := y+40.0+float(rows)*48.0
	var action_w := minf(265.0,(area.end.x-right_x-18.0)*.55)
	_place(_go,Rect2(right_x,command_y,action_w,48.0))
	_place(_how,Rect2(right_x+action_w+8.0,command_y,149.0,48.0))
	_action_area = Rect2(right_x,command_y,action_w,48.0)
	_surface.custom_minimum_size = Vector2(size.x,maxf(size.y,(area.end.y+safe_bottom)*_unit))
	_surface.size = _surface.custom_minimum_size
	_surface.queue_redraw()

func _draw_chapters() -> void:
	if _placard.size.x <= 0.0 or _row_rects.size() != MODES.size(): return
	_surface.draw_set_transform(Vector2.ZERO,0.0,Vector2(_unit,_unit))
	# One painted metal placard; no tint or overlay on the 3D view.
	_surface.draw_rect(Rect2(_placard.position+Vector2(5,6),_placard.size),Color(0,0,0,.54))
	_surface.draw_rect(_placard,DARK)
	_surface.draw_rect(_placard,Color("50605e"),false,1.0)
	_surface.draw_rect(Rect2(_placard.position,Vector2(_placard.size.x,4.0)),Color("ac7660"))
	_surface.draw_rect(_utility_area,DARK)
	_surface.draw_rect(_utility_area,Color("50605e"),false,1.0)
	if _mode_area.position.x >= _placard.end.x:
		var more := 49.0 if is_instance_valid(_legacy) else 5.0
		_surface.draw_rect(Rect2(_action_area.position-Vector2(4,4),_action_area.size+Vector2(8,more)),DARK)
	elif is_instance_valid(_legacy) and _legacy.position.x/_unit >= _placard.end.x:
		_surface.draw_rect(Rect2(_legacy.position/_unit,_legacy.size/_unit),DARK)
	var chip := _row_rects[selected]
	_surface.draw_rect(chip,Color("304445"))
	for i in MODES.size():
		var at := _row_rects[i].position + Vector2(9.0,27.0)
		_surface.draw_string(_display,at,"%02d"%(i+1),HORIZONTAL_ALIGNMENT_LEFT,-1.0,13,
			STAMP if i == selected else SOFT_INK)
	_surface.draw_rect(Rect2(chip.position,Vector2(3.0,chip.size.y)),STAMP)

func _document(next: String, _caption: String, heading: String) -> void:
	_reset(next)
	# No global blackout: the frozen (or live menu) view is still the real feed.
	_viewport_scroll()
	_scroll.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_AUTO
	_sheet = PanelContainer.new()
	_sheet.add_theme_stylebox_override("panel",_console_shell(20))
	_surface.add_child(_sheet)
	_sheet.resized.connect(_update_doc_extent)
	_body = VBoxContainer.new()
	_body.add_theme_constant_override("separation",9)
	_sheet.add_child(_body)
	var well := PanelContainer.new()
	well.add_theme_stylebox_override("panel",_display_well())
	_body.add_child(well)
	var readout := VBoxContainer.new()
	readout.add_theme_constant_override("separation",4)
	well.add_child(readout)
	var status_line := HBoxContainer.new()
	status_line.add_theme_constant_override("separation",7)
	readout.add_child(status_line)
	var led := ColorRect.new()
	led.color = Color("#d6a866") if next in ["pause","error","wait"] else Color("#859b6d")
	led.mouse_filter = Control.MOUSE_FILTER_IGNORE
	led.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	led.set_meta("archive_min",Vector2(5,5))
	led.custom_minimum_size = Vector2(5,5)
	status_line.add_child(led)
	var meta := _label(_channel_name(next),12,STAMP,"meta")
	meta.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	meta.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	status_line.add_child(meta)
	var head := _label(heading,29,LCD)
	head.add_theme_font_override("font",_mark)
	head.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	readout.add_child(head)
	_queue_layout()

func _channel_name(target: String) -> String:
	match target:
		"pause": return title().to_upper()
		"result": return tr2("СЕАНС ЗАКОНЧЕН","SESSION ENDED")
		"loading": return tr2("ЗАПУСК","STARTUP")
		"error": return tr2("ЗАПУСК ПРЕРВАН","STARTUP INTERRUPTED")
		"wait": return tr2("ОЖИДАНИЕ ИГРОКОВ","WAITING FOR PLAYERS")
		"lobby": return tr2("СЕТЕВОЕ ПОДКЛЮЧЕНИЕ","ONLINE CONNECTION")
		"options": return tr2("ИЗОБРАЖЕНИЕ / ЗВУК / УПРАВЛЕНИЕ","DISPLAY / AUDIO / CONTROLS")
		_: return title().to_upper()

func _layout_doc() -> void:
	_unit = maxf(1.0,1.0/_pixel_scale())
	_scale_tree(_sheet)
	var safe := _insets()
	var margin := clampf(size.x*.049,18.0*_unit,64.0*_unit)
	var compact := page in ["pause","hunt","loading","error","result"]
	var sheet_w := maxf(1.0,minf((394.0 if compact else 520.0)*_unit,size.x-margin*2.0-safe.x-safe.z))
	_sheet.size = Vector2(sheet_w,0)
	var top := maxf(24.0*_unit,margin*.88) + safe.y
	if page == "pause": top = maxf(top,size.y*.24)
	_sheet.position = Vector2(margin+safe.x,top)
	_update_doc_extent()

func _update_doc_extent() -> void:
	if not is_instance_valid(_surface) or not is_instance_valid(_sheet): return
	var tail := _sheet.position.y + _sheet.size.y + 40.0*_unit + _insets().w
	_surface.custom_minimum_size = Vector2(size.x,maxf(size.y,tail))

func _item_label(text: String, pixels: int, color: Color, kind := "regular") -> Label:
	var item := _label(text,pixels,color,kind)
	_body.add_child(item)
	return item

func _para(text: String, pixels := 20, color := INK) -> Label:
	var item := _item_label(text,pixels,color)
	item.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	return item

func _sep() -> void:
	var line := ColorRect.new()
	line.color = PAPER_RULE
	line.custom_minimum_size.y = 1.0
	line.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_body.add_child(line)

func _command(text: String,id: String,main_action := false) -> Button:
	var item := _button(text,id,19 if main_action else 17,"ink" if main_action else "paper",_body)
	item.set_meta("archive_min",Vector2(0,49 if main_action else 44))
	item.custom_minimum_size = item.get_meta("archive_min")
	return item

func _subfile(text := "") -> String:
	return "NIS FILES   /   " + (title() if text.is_empty() else text).to_upper()

func info() -> void:
	_document("info",_subfile(),tr2("Как играть","How to play"))
	var ru := ["Удерживайте Q, чтобы выбрать предмет. P достаёт самолётик. ЛКМ бросает, ПКМ кладёт предмет.",
		"Решите задачи на трёх щитках. Дежурный слышит бег и открывающиеся двери. Уходите из поля зрения и прячьтесь.",
		"Доставьте предмет в зону своей команды, затем соревнуйтесь в точности бросков. Нужны два игрока или больше.",
		"Дождитесь конца отсчёта в укрытии или найдите других игроков. Пользуйтесь отвлекающими звуками.",
		"Снимите необычное событие вместе с друзьями. Удерживайте цель в кадре и посмотрите запись в кабинете 305."]
	var en := ["Hold Q to choose an item, or press P for the paper plane. Left click throws, right click drops.",
		"Solve three panel puzzles. The monitor hears running and doors. Break line of sight and find cover.",
		"Deliver an object to your team’s zone and compete for accurate throws. Two or more players.",
		"Stay hidden until time runs out or find other players. Use cover and distractions.",
		"Film an unusual event with friends. Keep the subject framed and replay your footage in Room 305."]
	_para((en if prefs.lang=="en" else ru)[selected])
	_para(tr2("%s  ходьба   Shift  бег   C  присед\nПробел  прыжок   E  действие   Esc  пауза",
		"%s  walk   Shift  run   C  crouch\nSpace  jump   E  interact   Esc  pause") % prefs.movement_help(),16,SOFT_INK)
	_command(tr2("Играть →","Play →"),"play",true)
	if selected == 0:
		_group("ЛОКАЛЬНЫЙ ПРОГРЕСС","LOCAL PROGRESS")
		var profile := LocalProgress.new()
		_para(tr2("Уровень %d · %d XP · Самолёт %.1f м","Level %d · %d XP · Plane %.1f m")
			% [profile.level(),profile.xp(),profile.best_plane],17,SOFT_INK)
		var title := profile.feature_title(prefs.lang=="en")
		if not title.is_empty(): _para(title,18)
		var names := PackedStringArray()
		for id in profile.earned(): names.append(profile.badge(id,prefs.lang=="en"))
		if not names.is_empty(): _para(" · ".join(names),16,SOFT_INK)
	_command(tr2("Назад","Back"),"back")

func pick_hunt() -> void:
	_document("hunt",_subfile(),tr2("Охота Дежурного","Hall Monitor Hunt"))
	_command(tr2("Играть одному →","Play solo →"),"solo",true)
	_command(tr2("Играть с друзьями","Play with friends"),"connect")
	_command(tr2("Назад","Back"),"back")

func _edit(placeholder: String, value: String, length: int) -> LineEdit:
	var line := LineEdit.new()
	line.placeholder_text = placeholder
	line.text = value
	line.max_length = length
	line.set_meta("archive_min",Vector2(0,47.0))
	line.set_meta("archive_px",18)
	line.custom_minimum_size.y = 47.0
	line.add_theme_font_override("font",_font)
	line.add_theme_font_size_override("font_size",18)
	line.add_theme_color_override("font_color",INK)
	line.add_theme_color_override("font_uneditable_color",SOFT_INK)
	line.add_theme_color_override("font_placeholder_color",SOFT_INK)
	line.add_theme_color_override("caret_color",INK)
	line.add_theme_stylebox_override("normal",_box(STOCK,PAPER_RULE,1,1))
	line.add_theme_stylebox_override("focus",_box(Color.TRANSPARENT,STAMP,2,2))
	line.add_theme_stylebox_override("read_only",_box(STOCK,PAPER_RULE,1,1))
	_body.add_child(line)
	return line

func lobby(origin: String, reason := "") -> void:
	_document("lobby",_subfile(),tr2("Комната","Room"))
	_item_label(tr2("ИМЯ ИГРОКА","PLAYER NAME"),12,STAMP,"meta")
	name_field = _edit(tr2("Гость","Guest"),_nick,20)
	if not OS.has_feature("web"): _item_label(tr2("АДРЕС СЕРВЕРА","SERVER ADDRESS"),12,STAMP,"meta")
	address = _edit("http://127.0.0.1:4682",room_host if not room_host.is_empty() else origin,140)
	address.editable = not OS.has_feature("web")
	address.visible = address.editable
	_item_label(tr2("КОД ПРИГЛАШЕНИЯ","INVITE CODE"),12,STAMP,"meta")
	invite = _edit(tr2("Вставь код, чтобы войти","Paste a code to join"),_invite,10)
	_command(tr2("Создать комнату →","Create room →"),"host",true)
	_command(tr2("Войти по коду","Join by code"),"join")
	if OS.has_feature("web"): _command(tr2("Старая сетевая версия","Classic online version"),"legacy")
	_command(tr2("Назад","Back"),"back")
	_status = _para(reason,16,STAMP)

func waiting(code: String) -> void:
	_document("wait",_subfile(),tr2("Код комнаты","Room code"))
	_item_label(code,39,INK,"display")
	_command(tr2("Копировать код","Copy code"),"copy")
	_message = _para("",18)
	_go = _command(tr2("Начать матч →","Start round →"),"start",true)
	_command(tr2("Выйти","Leave"),"back")
	_status = _para("",16,STAMP)

func roster(packet: Dictionary, my_id: String) -> void:
	if not is_instance_valid(_message) or not is_instance_valid(_go): return
	var names := PackedStringArray()
	for entry in packet.players:
		names.append(entry.name if entry.name!="" else tr2("Гость","Guest"))
	_message.text = "  /  ".join(names)
	_go.disabled = packet.owner != my_id or packet.players.size() < 2
	_go.visible = packet.owner == my_id
	_status.text = tr2("Нужен ещё один игрок","Waiting for a second player") if packet.players.size()<2 		else ("" if packet.owner==my_id else tr2("Ждём старта от ведущего","Waiting for the host"))
	_queue_layout()

func status(value: String) -> void:
	if is_instance_valid(_status):
		_status.text = value
		_queue_layout()

func pause_menu() -> void:
	_document("pause",_subfile(),tr2("Пауза","Pause"))
	var resume := _command(tr2("Продолжить","Resume"),"resume",true)
	resume.tooltip_text = tr2("Продолжить · Esc","Resume · Esc")
	_command(tr2("Настройки","Settings"),"options")
	_command(tr2("В главное меню","Main menu"),"back")

func result(value: String, can_retry: bool) -> void:
	_document("result",_subfile(),tr2("Итог матча","Results"))
	_para(value,22)
	if can_retry: _command(tr2("Реванш →","Rematch →"),"retry",true)
	else: _para(tr2("Реванш запускает ведущий","The host can start a rematch"),17,SOFT_INK)
	_command(tr2("В главное меню","Main menu"),"back")

func inspect() -> void:
	_reset("inspect")
	var back := _button(tr2("Назад  /  Esc","Back  /  Esc"),"look",17,"ghost",self)
	back.set_anchors_preset(PRESET_BOTTOM_LEFT)
	back.offset_left = 27
	back.offset_top = -62
	back.offset_right = 194
	back.offset_bottom = -18
	back.grab_focus()

func _setting(key: String, ru: String,en: String) -> void:
	var line := HBoxContainer.new()
	line.add_theme_constant_override("separation",5)
	line.set_meta("archive_min",Vector2(0,45.0))
	line.custom_minimum_size.y = 45.0
	_body.add_child(line)
	var label := _label(tr2(ru,en),18,INK)
	label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	line.add_child(label)
	var left := _button("−","less_"+key,20,"paper",line)
	left.tooltip_text = tr2("Уменьшить: ", "Decrease: ") + label.text
	left.alignment = HORIZONTAL_ALIGNMENT_CENTER
	left.set_meta("archive_min",Vector2(44,44))
	left.custom_minimum_size = Vector2(44,44)
	var value := _label("",17,STAMP)
	value.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	value.set_meta("archive_min",Vector2(74,0))
	value.custom_minimum_size.x = 74
	line.add_child(value)
	_values[key] = value
	var right := _button("+","more_"+key,20,"paper",line)
	right.tooltip_text = tr2("Увеличить: ", "Increase: ") + label.text
	right.alignment = HORIZONTAL_ALIGNMENT_CENTER
	right.set_meta("archive_min",Vector2(44,44))
	right.custom_minimum_size = Vector2(44,44)

func _group(ru: String,en: String) -> void:
	_sep()
	_item_label(tr2(ru,en),14,STAMP,"meta")

func options() -> void:
	_document("options",_subfile(tr2("ПАРАМЕТРЫ","PREFERENCES")),tr2("Настройки","Settings"))
	_command(tr2("Готово","Done"),"done",true)
	_group("ИЗОБРАЖЕНИЕ","IMAGE")
	_setting("quality","Графика","Graphics")
	_setting("msaa","Сглаживание 3D","3D anti-aliasing")
	_setting("fov","Угол обзора","Field of view")
	_setting("auto_scale","Авторазрешение","Auto resolution")
	_setting("fps","Показывать FPS","Show FPS")
	_group("ИГРОВОЙ ИНТЕРФЕЙС","IN-GAME INTERFACE")
	_setting("hud_size","Размер подсказок","Hint and status size")
	_setting("hud_opacity","Фон подсказок","Hint and status background")
	_group("ЗВУК","SOUND")
	_setting("volume","Общий звук","Master")
	_setting("effects_volume","Шаги и эффекты","Foley and effects")
	_setting("ambience_volume","Шум школы","School ambience")
	_setting("music_volume","Музыка","Music")
	_setting("ui_volume","Интерфейс","Interface")
	_group("УПРАВЛЕНИЕ И ЭФФЕКТЫ","CONTROLS AND EFFECTS")
	_setting("sensitivity","Чувствительность мыши","Mouse sensitivity")
	_setting("touch_sensitivity","Чувствительность касания","Touch sensitivity")
	_setting("reduced","Меньше движения","Reduced motion")
	_setting("stride_camera","Покачивание при ходьбе","Walking camera bob")
	_setting("intensity","Атмосфера","Atmosphere")
	_setting("vhs","VHS","VHS")
	if not OS.has_feature("mobile"):
		_group("КЛАВИШИ ДВИЖЕНИЯ","MOVEMENT KEYS")
		for slot in Preferences.MOVE_DEFAULT.size():
			_movement_buttons.append(_command("", "movement_bind_%d" % slot))
		_command(tr2("Восстановить WASD","Restore WASD"),"movement_reset")
	_notice = _para("",16,STAMP)
	settings_updated()

func refresh_movement_bindings(message := "") -> void:
	var actions := ["Вперёд","Влево","Назад","Вправо"] if prefs.lang == "ru" else ["Forward","Left","Back","Right"]
	for i in _movement_buttons.size():
		var value := tr2("Нажмите клавишу…","Press a key…") if capture_movement_slot == i else OS.get_keycode_string(prefs.movement[i])
		_movement_buttons[i].text = "%s   ·   %s" % [actions[i],value]
	if is_instance_valid(_notice) and not message.is_empty():
		_notice.text = message

func settings_updated() -> void:
	if page != "options": return
	refresh_movement_bindings()
	for key in _values:
		var value: Variant = prefs.get(key)
		var text := str(value)
		match key:
			"quality": text = (["Низкая","Средняя","Высокая"] if prefs.lang=="ru" else ["Low","Med","High"])[value]
			"intensity": text = (["Выкл.","Мягкая","Обычная"] if prefs.lang=="ru" else ["Off","Soft","Standard"])[value]
			"msaa": text = [tr2("Авто","Auto"),tr2("Выкл.","Off"),"2×","4×"][int(value)+1]
			"reduced","stride_camera","vhs","fps","auto_scale": text = tr2("Вкл.","On") if value else tr2("Выкл.","Off")
			"volume","effects_volume","ambience_volume","music_volume","ui_volume","sensitivity","touch_sensitivity": text += "%"
			"fov": text += "°"
			"hud_size": text = [tr2("Малый","Small"),tr2("Обычный","Default"),tr2("Крупный","Large")][value]
			"hud_opacity": text = ["75%","90%","100%"][value]
		_values[key].text = text
	if is_instance_valid(_notice):
		_notice.text = "" if prefs.durable else tr2("Сохраняется только в этой сессии","Settings apply to this session only")

func loading(message: String) -> void:
	_document("loading",_subfile(),tr2("Загрузка","Loading"))
	_loading_title = _para(message,22)
	_command(tr2("Назад","Back"),"back")

func loading_status(message: String) -> void:
	if is_instance_valid(_loading_title): _loading_title.text = message

func error(message: String) -> void:
	_document("error",_subfile(),tr2("Не удалось загрузить","Could not load"))
	_para(message,21)
	_command(tr2("Повторить →","Try again →"),"retry_load",true)
	_command(tr2("В главное меню","Main menu"),"back")

func clear() -> void:
	_reset("game")
	hide()
