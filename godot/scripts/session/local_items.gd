extends CanvasLayer
## Free-only item wheel and local throwables; the paper plane keeps its separate flight path.
## Slots and physical dimensions/coefficients track the legacy school-items.js inventory.
signal equipped(id: String)
signal open_changed(value: bool)
signal contact(kind: StringName, at: Vector3)
signal activity_notice(text: String)
signal basket_scored(count: int)

const HudSkin := preload("res://scripts/ui/hud_style.gd")
const BallRules := preload("res://scripts/session/ball_activities.gd")
const ChalkBoard := preload("res://scripts/session/classroom_chalk.gd")
const HeldView := preload("res://scripts/session/free_item_view.gd")
const Paper := preload("res://scripts/session/paper_flight.gd")
const Waste := preload("res://scripts/session/local_bin.gd")
const Court := preload("res://scripts/session/local_basketball.gd")
const BASKETBALL := "basketball"
const IDS := ["plane", "apple", "paper", "eraser", "pencil", "bottle", "tennis", "chalk"]
const RU := ["Бумажный самолётик", "Откусанное яблоко", "Скомканная бумага", "Ластик",
	"Карандаш", "Бутылка с водой", "Теннисный мяч", "Мел", "Баскетбольный мяч"]
const EN := ["Paper plane", "Bitten apple", "Paper ball", "Eraser",
	"Pencil", "Water bottle", "Tennis ball", "Chalk", "Basketball"]
const TAB_RU := ["Самолёт","Яблоко","Бумага","Ластик","Карандаш","Бутылка","Мяч","Мел","Баскетбол"]
const TAB_EN := ["Plane","Apple","Paper","Eraser","Pencil","Bottle","Ball","Chalk","Basketball"]
const SIZES := [Vector3(.28,.045,.32), Vector3(.082,.076,.082), Vector3(.073,.071,.075),
	Vector3(.064,.025,.036), Vector3(.009,.177,.009), Vector3(.067,.211,.067),
	Vector3(.067,.067,.067), Vector3(.012,.063,.012), Vector3(.24,.24,.24)]
const MASSES := [.005,.125,.013,.026,.007,.024,.058,.011,.62]
const DRAGS := [.38,.22,1.45,.28,.58,.92,.31,.43,.18]
const BOUNCES := [.05,.24,.16,.19,.30,.37,.79,.29,.72]
const SPEEDS := [7.8,8.6,5.8,7.4,7.1,6.8,10.1,6.7,6.75]
const COLORS := [Color("e6dfcd"),Color("a9362d"),Color("ded8c4"),Color("ca7779"),
	Color("db9e39"),Color("9bb7af"),Color("aaa54a"),Color("e4ddca"),Color("b55324")]
const MAX_ACTIVE := 16
const TIME_TO_LIVE := 30.0
const WORLD_MASK := 1 | 4
const IMPACT: Array[StringName] = [&"paper", &"thump", &"paper", &"tap", &"tap", &"tin", &"tap", &"tap", &"thump"]

class ItemBody extends RigidBody3D:
	signal impact(at: Vector3)
	signal activity_contact(kind: String)
	var watch_tennis := false
	var watch_bottle := false
	var _past_inversion := false
	var _fluid_brake := false
	var _before_velocity := Vector3.ZERO
	var lifetime := 0.0
	var _last_impact := -1.0
	var _incoming_speed_sq := 0.0

	func _impact(_other: Node) -> void:
		if lifetime - _last_impact < 0.14 or maxf(_incoming_speed_sq, linear_velocity.length_squared()) < 0.60:
			return
		_last_impact = lifetime
		impact.emit(global_position)

	func _integrate_forces(state: PhysicsDirectBodyState3D) -> void:
		if watch_bottle:
			var upright := state.transform.basis.y.normalized().y
			_past_inversion = _past_inversion or upright < -.35
			# Water in the bottom shifts and dissipates spin on the return.
			# It removes angular energy only, never adjusts pose or predicts a success.
			_fluid_brake = _fluid_brake or (_past_inversion and upright > .985)
			if _fluid_brake: state.angular_velocity *= exp(-22.0 * state.step)
		if not watch_tennis: return
		var after := state.linear_velocity
		var kinds: Array[String] = []
		for i in state.get_contact_count():
			if not state.get_contact_collider_object(i) is StaticBody3D: continue
			var normal := state.get_contact_local_normal(i)
			if absf(normal.y) >= .72 and not "support" in kinds: kinds.append("support")
			var kind := BallRules.tennis_surface(normal, _before_velocity, after)
			if not kind.is_empty() and not kind in kinds: kinds.append(kind)
		# A corner hit must not masquerade as a clean rebound.
		if "floor" in kinds:
			kinds.erase("floor")
			kinds.push_front("floor")
		for kind in kinds: activity_contact.emit(kind)
		_before_velocity = after

	func _physics_process(delta: float) -> void:
		lifetime += delta
		_incoming_speed_sq = linear_velocity.length_squared()
		if lifetime >= TIME_TO_LIVE:
			queue_free()

class WheelDisplay extends Control:
	var wheel: CanvasLayer

	func _draw() -> void:
		wheel.draw_wheel(self)

var selected := ""
var wheel_open := false
var choice := -1
var _language := "ru"
var _pointer := Vector2.ZERO
var _touch := false
var _finger := -1
var _world: Node3D
var _view: WheelDisplay
var _bodies: Array[RigidBody3D] = []
var _eyes: Camera3D
var _held: HeldView
var _chalk: ChalkBoard
var _bin: Waste
var _court: Court
var _court_enabled := false
var _court_model := ""
var _bottle: ItemBody
var _tennis: ItemBody
var _reach_origin := Vector3.ZERO
var _reach_direction := Vector3.FORWARD
var activities := BallRules.new()

func _ready() -> void:
	layer = 12
	_view = WheelDisplay.new()
	_view.wheel = self
	_view.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_view)
	_view.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_view.resized.connect(_view.queue_redraw)
	_view.hide()
	get_window().focus_exited.connect(_lose_focus)

func configure(world: Node3D, language: String, eyes: Camera3D = null) -> void:
	_world = world
	_language = language
	_eyes = eyes
	if is_instance_valid(_held) and _held.get_parent() != eyes: _discard_held()
	if is_instance_valid(eyes) and not is_instance_valid(_held):
		_held = HeldView.new()
		_held.setup(eyes)
		_refresh_held()
	if is_instance_valid(_chalk) or not "assets" in world: return
	var assets: Variant = world.get("assets")
	if assets == null or assets.manifest.get("map",{}).get("geometry",{}).get("sha256","") != ChalkBoard.MODEL: return
	_chalk = ChalkBoard.new()
	_world.add_child(_chalk)
	_court_model = str(assets.manifest.map.geometry.sha256)
	_court_enabled = _court_model == Court.MODEL

	if _court_model == Waste.MODEL and is_instance_valid(eyes):
		var at := Waste.locate(_world.get_world_3d().direct_space_state,eyes.global_position,-eyes.global_basis.z)
		if at.is_finite():
			_bin = Waste.new()
			_bin.name = "FreeWasteBin"
			_world.add_child(_bin)
			_bin.install(at)
			_bin.scored.connect(_bin_score)

func _bin_score(count: int, best: int) -> void:
	activity_notice.emit(_loc("В корзине","In the bin") + " · %d · %s %d" % [count,_loc("рекорд","best"),best])

func _exit_tree() -> void:
	_discard_held()

func _discard_held() -> void:
	if not is_instance_valid(_held): return
	_held.hide()
	_held.queue_free()
	_held = null

func _refresh_held() -> void:
	if not is_instance_valid(_held): return
	var index := _slot_index(selected)
	if selected == "plane":
		_held.hold(selected,func(parent: Node3D) -> void: parent.add_child(Paper.make_visual()))
	elif index > 0:
		_held.hold(selected,_model.bind(index,SIZES[index]))
	else:
		_held.hold("",Callable())

func update_item_view(available: bool, reduced: bool, plane_ready: bool, delta: float) -> void:
	if not is_instance_valid(_held): return
	var ready := (selected != "plane" or plane_ready) and (selected != "tennis" or not activities.tennis_tracking())
	_held.choose_state(available and ready and not wheel_open,reduced)
	_held.tick(delta)

func item_view_gesture(action: StringName) -> void:
	if is_instance_valid(_held): _held.gesture(action)

func _slot_count() -> int:
	return IDS.size()+int(_court_enabled)

func _slot_id(i: int) -> String:
	return BASKETBALL if i == IDS.size() and _court_enabled else IDS[i]

func _slot_index(id: String) -> int:
	return IDS.size() if id == BASKETBALL and _court_enabled else IDS.find(id)

func _court_setup() -> bool:
	if not _court_enabled: return false
	if is_instance_valid(_court): return _court.rim.is_finite()
	var court := Court.new()
	_world.add_child(court)
	if not court.install(_court_model):
		court.queue_free()
		return false
	_court = court
	_court.scored.connect(_basket_score.bind(true))
	_court.drill_changed.connect(_basket_score.bind(false))
	return true

func basketball_baskets() -> int:
	return _court.baskets if is_instance_valid(_court) else 0

func _basket_score(scored: bool) -> void:
	if not is_instance_valid(_court): return
	if scored: basket_scored.emit(_court.baskets)
	if selected != BASKETBALL: return
	var label := _loc("Попадание", "Basket") if scored else _loc("Баскетбол", "Basketball")
	var value := "%s · %d · %s %d" % [label,_court.baskets,_loc("рекорд","best"),_court.best]
	match _court.drill_phase:
		"ready": value = _loc("Три попадания за 60 с · время с первого броска", "Three baskets in 60 s · first throw starts the clock")
		"running": value += " · %d/3 · %d" % [_court.drill_hits,ceili(60.0-_court.drill_elapsed)] + _loc(" с"," s")
		"expired": value += _loc(" · время вышло"," · time up")
		"completed": value += " · 3/3 · %.1f %s" % [_court.drill_elapsed,_loc("с","s")]
	activity_notice.emit(value)

func _lose_focus() -> void:
	cancel()
	if is_instance_valid(_held): _held.choose_state(false,false)
	activities.cancel_reach()
	if is_instance_valid(_chalk): _chalk.finish()

func set_active(value: bool) -> void:
	set_physics_process(value)
	if not value:
		if is_instance_valid(_held): _held.choose_state(false,false)
		activities.cancel_reach()
		if is_instance_valid(_chalk): _chalk.finish()

func _loc(ru: String, en: String) -> String:
	return ru if _language == "ru" else en

func toggle_practice() -> bool:
	if wheel_open or not is_physics_processing(): return false
	if selected == BASKETBALL:
		if not _court_setup():
			activity_notice.emit(_loc("Не удалось подтвердить кольца спортзала", "Could not verify the gym hoops"))
		else: _court.toggle_drill()
		return true
	if selected not in ["bottle","tennis"]: return false
	if activities.drill_phase == "running":
		activities.cancel_drill()
		activity_notice.emit(_loc("Испытание отменено", "Practice cancelled"))
	elif activities.start_drill(selected):
		activity_notice.emit(_practice_status() + " · " + _loc("V отменить", "V cancel"))
	else:
		activity_notice.emit(_loc("Дождись конца броска", "Wait for the throw to finish"))
	return true

func _practice_status() -> String:
	if activities.drill_phase == "idle" or activities.drill_kind != selected: return ""
	var completed := activities.drill_phase == "completed"
	var label := _loc("Готово", "Complete") if completed else _loc("Испытание", "Practice")
	if activities.drill_phase == "failed": label = _loc("Попытки закончились", "Out of attempts")
	if selected == "bottle":
		return "%s · %s %d/3 · %s %d/5" % [label, _loc("успешно", "made"), activities.drill_score,
			_loc("попытки", "throws"), activities.drill_attempts]
	var text := "%s · %s %d/3" % [label, _loc("ловли с лёта", "clean catches"), activities.drill_score]
	if completed: text += " · %.1f %s" % [activities.volley_elapsed_ms * .001, _loc("с","s")]
	if activities.volley_best_ms > 0: text += " · " + _loc("рекорд", "best") + " %.1f %s" % [activities.volley_best_ms * .001, _loc("с","s")]
	return text

func _with_practice(message: String, short: String) -> String:
	var practice := _practice_status()
	return message if practice.is_empty() else short + " · " + practice

func _bottle_notice() -> void:
	if selected != "bottle": return
	var title := _loc("Переворот бутылки", "Bottle Flip")
	var status := _loc("Бутылка в воздухе", "Bottle in flight")
	if activities.bottle_phase == "landed": status = _loc("Устояла", "Landed upright")
	elif activities.bottle_phase == "missed": status = _loc("Не устояла", "Miss")
	activity_notice.emit(_with_practice("%s · %s · %s %d · %s %d" % [title, status,
		_loc("серия", "streak"), activities.bottle_streak, _loc("рекорд", "best"), activities.bottle_best], status))

func _tennis_notice(message: String) -> void:
	if selected != "tennis": return
	activity_notice.emit(_with_practice("%s · %s %d · %s %d · %s %d" % [message, _loc("серия", "rally"), activities.tennis_streak,
		_loc("рекорд", "best"), activities.tennis_best, _loc("с лёта", "clean"), activities.clean_streak], message))

func _tennis_contact(kind: String, body: ItemBody) -> void:
	if body != _tennis: return
	if activities.tennis_contact(kind):
		if activities.tennis_phase == "returned":
			_tennis_notice(_loc("Отскок! Нажми бросок, чтобы поймать", "Rebound! Press throw to catch"))
		else: _tennis_notice(_loc("Мимо · серия сброшена", "Miss · rally reset"))

func _try_catch(origin: Vector3, heading: Vector3) -> bool:
	if not is_instance_valid(_tennis) or _tennis.is_queued_for_deletion() or not activities.tennis_can_catch(): return false
	var delta := _tennis.global_position - origin
	if delta.length_squared() > 1.75 ** 2 or delta.normalized().dot(heading) < .59: return false
	var trace := PhysicsRayQueryParameters3D.create(origin, _tennis.global_position, WORLD_MASK, [_tennis.get_rid()])
	trace.hit_from_inside = true
	if not _world.get_world_3d().direct_space_state.intersect_ray(trace).is_empty(): return false
	var clean := activities.catch_tennis()
	_tennis.queue_free()
	_tennis = null
	contact.emit(&"tap", origin + heading * .25)
	_tennis_notice(_loc("Поймано с лёта", "Clean catch") if clean else _loc("Поймано после отскока от пола", "Caught after one floor bounce"))
	return true

func _physics_process(dt: float) -> void:
	if not is_instance_valid(_world) or not _world.is_inside_tree(): return
	activities.tick_drill(dt)
	if is_instance_valid(_court): _court.tick(dt)
	if is_instance_valid(_chalk) and _chalk.drawing and is_instance_valid(_eyes):
		_chalk.update_stroke(_chalk.target(_eyes.global_position,-_eyes.global_basis.z))
	if activities.bottle_phase == "flight":
		if not is_instance_valid(_bottle) or _bottle.is_queued_for_deletion():
			activities.finish_bottle(false)
			_bottle_notice()
		else:
			var speed := _bottle.linear_velocity.length()
			var spin := _bottle.angular_velocity.length()
			var supported := false
			if speed <= .11 and spin <= .22:
				var at := _bottle.global_position
				var down := at - Vector3.UP * (SIZES[5].y * .5 + .029)
				var trace := PhysicsRayQueryParameters3D.create(at, down, WORLD_MASK, [_bottle.get_rid()])
				var support := _world.get_world_3d().direct_space_state.intersect_ray(trace)
				supported = not support.is_empty() and (support.normal as Vector3).y >= .72
			if activities.sample_bottle(dt, _bottle.global_basis.y.normalized().y, supported, speed, spin): _bottle_notice()
	if activities.tennis_tracking():
		if not is_instance_valid(_tennis) or _tennis.is_queued_for_deletion():
			activities.reset_tennis("missed")
			_tennis_notice(_loc("Мимо · серия сброшена", "Miss · rally reset"))
		elif activities.tick_tennis(dt):
			_tennis_notice(_loc("Мяч потерян · серия сброшена", "Ball lost · rally reset"))
		elif selected == "tennis" and not wheel_open and activities.tennis_can_catch():
			var origin := _eyes.global_position if is_instance_valid(_eyes) else _reach_origin
			var heading := -_eyes.global_basis.z if is_instance_valid(_eyes) else _reach_direction
			_try_catch(origin, heading)

func set_item(id: String, announce := false) -> void:
	if not id.is_empty() and _slot_index(id) < 0: return
	if id != selected and is_instance_valid(_chalk): _chalk.finish()
	if id != selected and selected == activities.drill_kind: activities.cancel_drill()
	if id != selected and selected == "tennis":
		activities.reset_tennis()
		if is_instance_valid(_tennis): _tennis.watch_tennis = false
		_tennis = null
	selected = id
	_refresh_held()
	if id == BASKETBALL: _court_setup()
	if is_instance_valid(_view): _view.queue_redraw()
	if announce: equipped.emit(id)

func selection_hint() -> String:
	var i := _slot_index(selected)
	if i < 0: return ""
	var title: String = RU[i] if _language == "ru" else EN[i]
	var controls := "ЛКМ бросить · ПКМ положить" if _language == "ru" else "LMB throw · RMB drop"
	if selected == "plane":
		controls = "ЛКМ бросить · P убрать" if _language == "ru" else "LMB throw · P put away"
	if selected == "bottle":
		controls = _loc("Нацелься немного вверх и подбрось · бутылка должна устоять", "Aim a little upward and throw · land the bottle upright")
	elif selected == "tennis":
		controls = _loc("Брось в стену · повторное нажатие ловит", "Throw against a wall · press again to catch")
	if selected in ["bottle","tennis"]: controls += _loc(" · V испытание", " · V practice")
	if is_instance_valid(_chalk) and selected == "chalk":
		controls = _loc("Наведи на учебную доску F3 · начни и заверши действием", "Aim at the F3 board · press action to start or finish")
	elif is_instance_valid(_chalk) and selected == "eraser":
		controls = _loc("Наведи на линию на доске F3 · сотри действием", "Aim at a stroke on the F3 board · press action to erase")
	if selected == BASKETBALL:
		controls = _loc("Кольца в спортзале · приподними прицел · V испытание", "Hoops in the gym · aim up · V practice") if is_instance_valid(_court) \
			else _loc("Кольца недоступны для этой версии карты", "Hoops unavailable on this map build")
	return title + " · " + controls

func open_touch() -> void:
	if wheel_open: cancel()
	else: _open(true)

func cancel() -> void:
	var was_open := wheel_open
	wheel_open = false
	choice = -1
	_finger = -1
	if is_instance_valid(_view): _view.hide()
	if was_open: open_changed.emit(false)

func _open(touch: bool) -> void:
	if wheel_open or not is_instance_valid(_view): return
	if is_instance_valid(_chalk): _chalk.finish()
	wheel_open = true
	if is_instance_valid(_held): _held.choose_state(false,false)
	_touch = touch
	_finger = -1
	_pointer = Vector2.ZERO
	choice = -1
	_view.show()
	_view.queue_redraw()
	open_changed.emit(true)

func _confirm() -> void:
	var index := choice
	cancel()
	if index >= 0 and index < _slot_count(): set_item(_slot_id(index), true)

func _pick(index: int) -> void:
	if index == choice: return
	choice = index
	_view.queue_redraw()

static func sector(offset: Vector2, deadzone := 12.0, slots := 8) -> int:
	if offset.length_squared() < deadzone * deadzone: return -1
	return posmod(roundi(atan2(offset.x, -offset.y) / TAU * slots), slots)

func _touch_sector(point: Vector2) -> int:
	var offset := point - _view.size * .5
	var factor := _fit(_view.size)
	return sector(offset, 64.0 * factor, _slot_count()) if offset.length() <= 236.0 * factor else -1

## Boot calls before mouse look or gameplay hotkeys and marks true as consumed.
func handle_input(event: InputEvent) -> bool:
	if event is InputEventKey:
		var key: int = event.physical_keycode if event.physical_keycode != 0 else event.keycode
		if key == KEY_V and event.pressed and not event.echo and not wheel_open:
			return toggle_practice()
		if key == KEY_Q:
			if event.pressed:
				if not event.echo: _open(false)
			elif wheel_open and not _touch:
				_confirm()
			return true
		if not wheel_open: return false
		if event.pressed:
			match key:
				KEY_ESCAPE: cancel()
				KEY_ENTER, KEY_KP_ENTER, KEY_SPACE: _confirm()
				KEY_LEFT, KEY_UP: _pick(0 if choice < 0 else posmod(choice - 1, _slot_count()))
				KEY_RIGHT, KEY_DOWN: _pick(0 if choice < 0 else posmod(choice + 1, _slot_count()))
				KEY_1, KEY_2, KEY_3, KEY_4, KEY_5, KEY_6, KEY_7, KEY_8, KEY_9:
					if key - KEY_1 < _slot_count(): _pick(key - KEY_1)
		return true
	if not wheel_open: return false
	if event is InputEventMouseMotion and not _touch:
		_pointer = (_pointer + event.relative).limit_length(88.0)
		_pick(sector(_pointer,12.0,_slot_count()))
		return true
	if event is InputEventMouseButton and not _touch:
		if event.pressed and event.button_index == MOUSE_BUTTON_LEFT: _confirm()
		elif event.pressed and event.button_index == MOUSE_BUTTON_RIGHT: cancel()
		return true
	if event is InputEventScreenTouch:
		if event.pressed and _finger < 0:
			_finger = event.index
			_pick(_touch_sector(event.position))
		elif not event.pressed and event.index == _finger:
			if not event.canceled: _pick(_touch_sector(event.position))
			else: _pick(-1)
			_confirm()
		return true
	if event is InputEventScreenDrag:
		if event.index == _finger: _pick(_touch_sector(event.position))
		return true
	return event is InputEventMouse

func _fit(area: Vector2) -> float:
	return minf(1.0, minf(area.x / 520.0, area.y / 510.0))

func draw_wheel(canvas: Control) -> void:
	var center := canvas.size * 0.5
	var factor := _fit(canvas.size)
	var font := HudSkin.semibold()
	var readout := HudSkin.mono()
	canvas.draw_rect(Rect2(Vector2.ZERO,canvas.size),Color("12181259"))
	canvas.draw_circle(center,85.0*factor,HudSkin.SCREEN,true,-1,true)
	canvas.draw_arc(center,85.0*factor,0.0,TAU,48,HudSkin.EDGE,maxf(1.0,1.4*factor),true)
	for i in _slot_count():
		var angle := i*TAU/_slot_count()
		var dir := Vector2(sin(angle),-cos(angle))
		var pos := center+dir*149.0*factor
		var hot := i == choice
		var active: bool = _slot_id(i) == selected
		var wedge := _sector_shape(center,angle,factor)
		canvas.draw_colored_polygon(wedge,HudSkin.STOCK_FIRM if hot else HudSkin.PANEL)
		wedge.append(wedge[0])
		canvas.draw_polyline(wedge,HudSkin.FOCUS if hot or active else HudSkin.EDGE,maxf(1.0,1.5*factor),true)
		if active:
			canvas.draw_circle(center+dir*184.0*factor,3.0*factor,HudSkin.SIGNAL,true,-1,true)
		var title: String = TAB_RU[i] if _language == "ru" else TAB_EN[i]
		_text(canvas,readout,pos+Vector2(0,-5)*factor,str(i+1),maxi(10,roundi(16*factor)),
			HudSkin.FOCUS if hot else HudSkin.MUTED)
		_text(canvas,font,pos+Vector2(0,19)*factor,title,
			_fit_text(font,title,106.0*factor,maxi(11,roundi(16*factor))),HudSkin.PAPER)
	var shown := choice if choice >= 0 else _slot_index(selected)
	var title := "Предметы" if _language == "ru" else "Items"
	if shown >= 0:
		title = RU[shown] if _language == "ru" else EN[shown]
	_text(canvas,font,center+Vector2(0,6)*factor,title,
		_fit_text(font,title,149.0*factor,maxi(12,roundi(21*factor))),HudSkin.PAPER)
	var help := "Мышь или стрелки · Отпусти Q для выбора · Esc отменить" if _language == "ru" \
		else "Mouse or arrow keys · Release Q to equip · Esc cancels"
	if _touch: help = "Коснись предмета" if _language == "ru" else "Tap an item"
	_text(canvas,font,center+Vector2(0,221)*factor,help,
		_fit_text(font,help,canvas.size.x-30.0,maxi(11,roundi(15*factor))),HudSkin.TEXT)

func _sector_shape(center: Vector2, angle: float, factor: float) -> PackedVector2Array:
	# Same angles as the current input selection; no invisible
	# mismatch between the highlighted tab and the selected item.
	var width := TAU/_slot_count()*0.5-0.023
	var path := PackedVector2Array()
	for i in 9:
		var ray := angle+lerpf(-width,width,float(i)/8.0)
		path.append(center+Vector2(sin(ray),-cos(ray))*197.0*factor)
	for i in 9:
		var ray := angle+lerpf(width,-width,float(i)/8.0)
		path.append(center+Vector2(sin(ray),-cos(ray))*91.0*factor)
	return path

func _fit_text(font: Font, value: String, width: float, px: int) -> int:
	while px > 6 and font.get_string_size(value,HORIZONTAL_ALIGNMENT_LEFT,-1,px).x > width:
		px -= 1
	return px

func _text(canvas: Control,font: Font,pos: Vector2,value: String,px: int,ink: Color) -> void:
	var length := font.get_string_size(value,HORIZONTAL_ALIGNMENT_LEFT,-1,px).x
	canvas.draw_string(font, pos - Vector2(length*.5,0), value, HORIZONTAL_ALIGNMENT_LEFT,-1,px,ink)

## The player remains outside the throwable collision mask; refuse a spawn through the map.
func throw_ordinary(origin: Vector3, heading: Vector3, drop := false) -> bool:
	var index := _slot_index(selected)
	if index < 1 or not is_instance_valid(_world) or not _world.is_inside_tree() 			or not origin.is_finite() or not heading.is_finite() or heading.length_squared() < 0.01: return false
	var forward := heading.normalized()
	if selected == BASKETBALL:
		if not _court_setup():
			activity_notice.emit(_loc("Не удалось подтвердить кольца спортзала", "Could not verify the gym hoops"))
			return true
		if not _court.nearest(origin).is_finite():
			activity_notice.emit(_loc("Подойди к кольцу в спортзале", "Approach a hoop in the gym"))
			return true
		if not drop and Court.shot_velocity(forward).length_squared() < .01:
			activity_notice.emit(_loc("Направь бросок к кольцу", "Aim toward the hoop"))
			return true
	if is_instance_valid(_chalk) and selected in ["chalk","eraser"] and not drop:
		if _chalk.drawing:
			_chalk.finish()
			activity_notice.emit(_loc("Линия сохранена", "Stroke saved"))
			return true
		var at := _chalk.target(origin,forward)
		if at.is_finite():
			if selected == "chalk":
				_chalk.begin(at)
				item_view_gesture(&"touch")
				activity_notice.emit(_loc("Рисуешь · нажми ещё раз, чтобы закончить", "Drawing · press again to finish"))
			elif _chalk.erase(at):
				item_view_gesture(&"touch")
				activity_notice.emit(_loc("Линия стёрта", "Stroke erased"))
			else:
				activity_notice.emit(_loc("Наведи на нарисованную линию", "Aim at a drawn line"))
			return true
	if selected == "tennis" and not drop and activities.tennis_tracking():
		activities.tennis_reach()
		_reach_origin = origin
		_reach_direction = forward
		_try_catch(origin, forward)
		return true
	var spawn := origin + forward * .38 - Vector3.UP * .14
	var state := _world.get_world_3d().direct_space_state
	var launch_ray := PhysicsRayQueryParameters3D.create(origin, spawn, WORLD_MASK)
	launch_ray.hit_from_inside = true
	if not state.intersect_ray(launch_ray).is_empty(): return false
	var size: Vector3 = SIZES[index]
	var clearance := SphereShape3D.new()
	clearance.radius = Court.BALL_RADIUS if selected == BASKETBALL else size.length() * 0.5
	var query := PhysicsShapeQueryParameters3D.new()
	query.shape = clearance
	query.transform = Transform3D(Basis.IDENTITY, spawn)
	query.collision_mask = WORLD_MASK
	if not state.intersect_shape(query, 1).is_empty(): return false
	var live_bodies: Array[RigidBody3D] = []
	for old in _bodies:
		if is_instance_valid(old) and not old.is_queued_for_deletion(): live_bodies.append(old)
	_bodies = live_bodies
	if _bodies.size() >= MAX_ACTIVE:
		_bodies.pop_front().queue_free()
	var item := ItemBody.new()
	item.name = "FreeItem_" + selected
	item.set_meta("school_item", selected)
	item.collision_layer = 4
	item.collision_mask = WORLD_MASK
	item.continuous_cd = true
	item.contact_monitor = true
	item.max_contacts_reported = 5 if selected == "tennis" and not drop else 2
	item.body_entered.connect(item._impact)
	var impact_kind := IMPACT[index]
	item.impact.connect(func(at: Vector3) -> void: contact.emit(impact_kind, at))
	item.mass = MASSES[index]
	item.linear_damp = DRAGS[index]
	item.angular_damp = .8
	item.physics_material_override = PhysicsMaterial.new()
	item.physics_material_override.bounce = BOUNCES[index]
	item.physics_material_override.friction = .56
	var coll := CollisionShape3D.new()
	if index in [1,2,6,8]:
		var shape := SphereShape3D.new()
		shape.radius = maxf(size.x,size.z)*.5
		coll.shape = shape
	elif index in [4,5,7]:
		var shape := CylinderShape3D.new()
		shape.radius = maxf(size.x,size.z)*.5
		shape.height = size.y
		coll.shape = shape
	else:
		var shape := BoxShape3D.new()
		shape.size = size
		coll.shape = shape
	item.add_child(coll)
	_model(item, index, size)
	_world.add_child(item)
	item.global_position = spawn
	item.linear_velocity = Vector3.ZERO if drop else forward * float(SPEEDS[index]) + Vector3.UP * .65
	item.angular_velocity = Vector3.ZERO if drop else Vector3(2.5, 1.8, -1.3)
	if selected == "bottle" and not drop:
		var launch := BallRules.bottle_launch(forward)
		item.linear_damp = .18
		item.angular_damp = .08
		item.center_of_mass_mode = RigidBody3D.CENTER_OF_MASS_MODE_CUSTOM
		item.center_of_mass = Vector3(0.0,-.034,0.0)
		item.physics_material_override.bounce = .04
		item.physics_material_override.friction = .73
		item.watch_bottle = true
		item.linear_velocity = launch[0]
		item.angular_velocity = launch[1]
		activities.start_bottle()
		_bottle = item
		_bottle_notice()
	elif selected == "tennis":
		if is_instance_valid(_tennis):
			_tennis.watch_tennis = false
			_tennis = null
		if drop:
			activities.reset_tennis("ready")
			_tennis_notice(_loc("Мяч положен", "Ball put down"))
		else:
			activities.start_tennis()
			item.watch_tennis = true
			item.activity_contact.connect(_tennis_contact.bind(item))
			_tennis = item
			_tennis_notice(_loc("Мяч в игре", "Ball in play"))
	if selected == BASKETBALL and not drop:
		item.linear_damp_mode = RigidBody3D.DAMP_MODE_REPLACE
		item.linear_velocity = Court.shot_velocity(forward)
		_court.track(item)
	_bodies.append(item)
	if not drop and is_instance_valid(_bin): _bin.track(item)
	item_view_gesture(&"drop" if drop else &"release")
	return true

func _model(item: Node3D, index: int, size: Vector3) -> void:
	var tint: Color = COLORS[index]
	match index:
		1:
			_apple(item, tint)
			_cylinder(item,.002,.003,.016,.039,Color("503925"),6).rotate_z(-.22)
		2,6:
			var sphere := SphereMesh.new()
			sphere.radius = size.x*.5
			sphere.height = size.y
			sphere.radial_segments = 7 if index == 2 else 16
			sphere.rings = 4 if index == 2 else 8
			_mesh(item,sphere,Vector3.ZERO,tint)
			if index == 6:
				var stripe := TorusMesh.new()
				stripe.inner_radius = .0328
				stripe.outer_radius = .034
				stripe.rings = 18
				stripe.ring_segments = 4
				_mesh(item,stripe,Vector3.ZERO,Color("f1ead9")).rotate_x(.8)
		3:
			_box(item,size,Vector3.ZERO,tint)
			_box(item,Vector3(.028,.026,.0365),Vector3(-.008,0,0),Color("384d73"))
		4:
			_cylinder(item,.0043,.0043,.146,-.006,tint,6)
			_cylinder(item,.0011,.0043,.014,.074,Color("ccaa78"),6)
			_cylinder(item,.0001,.0011,.006,.084,Color("343335"),6)
			_cylinder(item,.0044,.0044,.006,-.078,Color("bbb3a0"),6)
			_cylinder(item,.004,.0042,.006,-.084,Color("b76872"),6)
		5:
			_cylinder(item,.032,.033,.145,-.025,tint,12)
			_cylinder(item,.012,.032,.031,.063,tint,12)
			_cylinder(item,.011,.012,.012,.083,tint,12)
			_cylinder(item,.013,.013,.016,.097,Color("386984"),12)
			_cylinder(item,.0336,.0336,.031,-.008,Color("748f88"),12)
		7:
			_cylinder(item,.0051,.0059,.058,-.001,tint,8)
			_cylinder(item,.0047,.0051,.003,.029,Color("f1e7d7"),8)
		8:
			var sphere := SphereMesh.new()
			sphere.radius = Court.BALL_RADIUS
			sphere.height = size.y
			sphere.radial_segments = 18
			sphere.rings = 10
			_mesh(item,sphere,Vector3.ZERO,tint)
			var seam := TorusMesh.new()
			seam.inner_radius = .1193
			seam.outer_radius = .1205
			seam.rings = 22
			seam.ring_segments = 4
			for angle: float in [0.0,PI*.5]:
				_mesh(item,seam,Vector3.ZERO,Color("#553325")).rotate_x(angle)

func _apple(item: Node3D, tint: Color) -> void:
	var fruit := SphereMesh.new()
	fruit.radius = 1.0
	fruit.height = 2.0
	fruit.radial_segments = 18
	fruit.rings = 12
	var source := fruit.get_mesh_arrays()
	var vertices: PackedVector3Array = source[Mesh.ARRAY_VERTEX]
	var colors := PackedColorArray()
	var normals: PackedVector3Array = source[Mesh.ARRAY_NORMAL]
	for i in vertices.size():
		var point := vertices[i]
		var flesh := point.x > .66 and point.y > -.18 and point.y < .82 and absf(point.z) < .64
		if flesh:
			point.x = .54 + .045 * cos(point.z * 16 + point.y * 12)
			normals[i] = Vector3.RIGHT
		vertices[i] = point * Vector3(.041,.035,.041)
		colors.append(Color("f3dcab") if flesh else tint)
	source[Mesh.ARRAY_VERTEX] = vertices
	source[Mesh.ARRAY_COLOR] = colors
	source[Mesh.ARRAY_NORMAL] = normals
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES,source)
	var object := _mesh(item,mesh,Vector3.ZERO,Color.WHITE)
	(object.material_override as StandardMaterial3D).vertex_color_use_as_albedo = true

func _box(item: Node3D,size: Vector3,pos: Vector3,tint: Color) -> MeshInstance3D:
	var mesh := BoxMesh.new()
	mesh.size = size
	return _mesh(item,mesh,pos,tint)

func _cylinder(item: Node3D,top: float,bottom: float,height: float,y: float,tint: Color,sides: int) -> MeshInstance3D:
	var mesh := CylinderMesh.new()
	mesh.top_radius = top
	mesh.bottom_radius = bottom
	mesh.height = height
	mesh.radial_segments = sides
	mesh.rings = 0
	return _mesh(item,mesh,Vector3(0,y,0),tint)

func _mesh(item: Node3D,mesh: Mesh,pos: Vector3,tint: Color) -> MeshInstance3D:
	var object := MeshInstance3D.new()
	object.mesh = mesh
	object.position = pos
	var material := StandardMaterial3D.new()
	material.albedo_color = tint
	material.roughness = .80
	object.material_override = material
	item.add_child(object)
	return object
