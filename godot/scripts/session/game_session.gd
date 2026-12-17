extends Node3D

signal ready_to_play
signal download_progress(received: int, total: int)
signal load_failed(reason: String)
signal hint(text: String)
signal finished(text: String)
signal lock_controls(locked: bool)

const WebWorld := preload("res://scripts/session/web_world.gd")
const World := preload("res://scripts/world/SchoolWorld.gd")
const Player := preload("res://scripts/actors/player.gd")
const Director := preload("res://scripts/modes/mode_director.gd")
const Settings := preload("res://scripts/ui/preferences.gd")
const AfterHours := preload("res://scripts/session/after_hours.gd")
const Paper := preload("res://scripts/session/paper_flight.gd")
const Cover := preload("res://scripts/session/local_cover.gd")
const ClassroomPower := preload("res://scripts/session/classroom_power.gd")
const LocalItems := preload("res://scripts/session/local_items.gd")
const LocalProgress := preload("res://scripts/session/local_progress.gd")
const SchoolAudio := preload("res://scripts/session/school_audio.gd")
const WORLD := preload("res://scenes/world/SchoolWorld.tscn")
const PLAYER := preload("res://scenes/actors/Player.tscn")
const DIRECTOR := preload("res://scenes/modes/ModeDirector.tscn")

var world: World
var player: Player
var director: Director
var mode := "free"
var online := false
var running := false
var controls_locked := false
var _entered := false
var _settings: Settings
var _audio: SchoolAudio
var items: LocalItems
var cover := Cover.new()
var _last_cover_key := ""
var _last_cover_busy := false
var network_movement := true
var paper_armed := false
var paper_count := 0
var paper_record := 0.0
var _progress: LocalProgress
var _paper: Paper
var _after_hours: AfterHours

func start(selected: String, preferences: Settings, network: bool) -> void:
	mode = selected
	_settings = preferences
	online = network
	if OS.has_feature("web") and FileAccess.file_exists(WebWorld.MANIFEST):
		var loader := WebWorld.new()
		add_child(loader)
		loader.progress.connect(download_progress.emit)
		var mounted := await loader.prepare(not online)
		loader.queue_free()
		if not is_inside_tree(): return
		if not mounted:
			load_failed.emit("Проверь соединение и повтори загрузку карты." if _settings.lang == "ru" \
				else "Check the connection and retry the map download.")
			return
	world = WORLD.instantiate() as World
	if "solo" in world: world.set("solo",not online)
	world.allow_dynamic_furniture = mode == "free" and not online
	add_child(world)
	var end := Time.get_ticks_msec() + 45000
	while is_inside_tree() and not world.is_ready_for_play():
		if not world.assets.error_message.is_empty() or Time.get_ticks_msec() > end:
			load_failed.emit(world.assets.error_message)
			return
		await get_tree().process_frame
	if not is_inside_tree(): return
	player = PLAYER.instantiate() as Player
	player.free_pace = mode == "free" and not online
	add_child(player)
	var forward: Vector3 = world.marker_directions.get(world.assets.manifest.map.defaultSpawnId, Vector3.FORWARD)
	player.spawn(world.spawn_point(), atan2(-forward.x,-forward.z), asin(clampf(forward.y,-1.0,1.0)))
	if mode == "free" and not online and is_instance_valid(world.furniture):
		world.furniture.bind_player(player)
	director = DIRECTOR.instantiate() as Director
	add_child(director)
	director.hint.connect(hint.emit)
	director.finished.connect(finished.emit)
	director.lock_controls.connect(_lock)
	_audio = SchoolAudio.new()
	add_child(_audio)
	_audio.configure(world,player.eyes)
	player.stride.connect(_stride)
	player.landed.connect(func(point: Vector3) -> void: _stride(point,true,true))
	world.door_changed.connect(_door_changed)
	director.setup(mode,world,player,player.eyes,_settings.lang,online)
	if mode == "free" and not online:
		_progress = LocalProgress.new()
		paper_record = _progress.best_plane
		_after_hours = AfterHours.new()
		add_child(_after_hours)
		_after_hours.configure(player.eyes,randi())
		items = LocalItems.new()
		add_child(items)
		items.configure(world,_settings.lang,player.eyes)
		items.contact.connect(_audio.contact)
		items.activity_notice.connect(_ball_notice)
		items.basket_scored.connect(_basket_scored)
		items.equipped.connect(_item_equipped)
		items.open_changed.connect(func(value: bool) -> void:
			if is_instance_valid(player): player.look_blocked = value)
	apply_settings()
	await get_tree().physics_frame
	if not is_inside_tree(): return
	_entered = true
	ready_to_play.emit()

func _process(dt: float) -> void:
	if _entered and is_instance_valid(world) and not world.assets.error_message.is_empty():
		_entered = false
		load_failed.emit(world.assets.error_message)
		return
	if _entered and is_instance_valid(player):
		if running:
			cover.step(dt)
			_sync_cover_view()
		player.enabled = running and not controls_locked and cover.key.is_empty() and network_movement
		if is_instance_valid(items) and not items.selected.is_empty():
			items.update_item_view(_can_use_items() and not _holding_furniture(),player.reduced,not is_instance_valid(_paper),dt)
		world.track(director.stream_focus(player.global_position))
		if is_instance_valid(_after_hours): _after_hours.quiet = not cover.key.is_empty()

func apply_settings() -> void:
	if not is_instance_valid(player): return
	player.reduced = _settings.reduced
	player.stride_camera = _settings.stride_camera
	player.sensitivity = _settings.sensitivity * 0.01
	if cover.key.is_empty(): player.eyes.fov = _settings.fov
	else: cover.set_fov(_settings.fov)
	world.assets.set_reflections(_settings.quality > 0)
	if is_instance_valid(_after_hours): _after_hours.level = mini(_settings.intensity,1) if _settings.reduced else _settings.intensity

func set_running(value: bool) -> void:
	running = value
	if is_instance_valid(_audio): _audio.set_running(value)
	if is_instance_valid(items): items.set_active(value)
	if not value: _cancel_items()
	if is_instance_valid(player):
		player.enabled = value and not controls_locked and cover.key.is_empty() and network_movement
		if not value:
			player.axis = Vector2.ZERO
			player.touch_run = false
			player.touch_low = false
	if is_instance_valid(director):
		if director.active and not director.active.ended:
			director.active.hud.visible = value
			director.active.set_process_unhandled_key_input(value)
		if not online:
			director.process_mode = Node.PROCESS_MODE_INHERIT if value else Node.PROCESS_MODE_DISABLED
	if not online and _entered:
		if is_instance_valid(_paper): _paper.set_physics_process(value)
		if is_instance_valid(_after_hours):
			_after_hours.set_physics_process(value)
			_after_hours.pause_audio(not value)
		player.set_physics_process(value and cover.key.is_empty())
		world.process_mode = Node.PROCESS_MODE_INHERIT if value else Node.PROCESS_MODE_DISABLED

func interact(transport: Node) -> bool:
	if not _entered or not running or controls_locked or _wheel_open(): return false
	if not cover.key.is_empty():
		if cover.busy(): return true
		if online:
			return transport != null and transport.has_method("use_cover") and transport.use_cover()
		return set_cover("")
	if online and (not network_movement or player.network_carrying): return false
	if _holding_furniture():
		world.furniture.release()
		hint.emit("")
		return true
	if director.use(): return true
	if mode == "free" and not online and ClassroomPower.aimed(world,player):
		var light_on := ClassroomPower.toggle(world)
		_audio.contact(&"switch",ClassroomPower.CENTER)
		hint.emit(("Свет включён" if light_on else "Свет выключен") if _settings.lang == "ru"
			else ("Lights on" if light_on else "Lights off"))
		return true
	if _can_use_items() and is_instance_valid(world.furniture) and world.furniture.try_grab():
		return true
	var pos := player.eyes.global_position
	var direction := -player.eyes.global_basis.z
	var target := cover.target(world,pos,direction)
	if not target.is_empty():
		if online:
			return transport != null and transport.has_method("use_cover") and transport.use_cover(target)
		return set_cover(target)
	if online:
		var request := world.door_command(pos,direction)
		return not request.is_empty() and transport != null and transport.command(request) >= 0
	return world.use_door(pos,direction)

func set_cover(next: String) -> bool:
	if not is_instance_valid(player) or not cover.set_confirmed(world,player,next,not online,running or online):
		return false
	_cancel_items()
	_sync_cover_view()
	return true

func _sync_cover_view() -> void:
	var busy := cover.busy()
	if cover.key == _last_cover_key and busy == _last_cover_busy: return
	if cover.key != _last_cover_key:
		_audio.set_cover(not cover.key.is_empty(),player.eyes.global_position)
		apply_settings()
	_last_cover_key = cover.key
	_last_cover_busy = busy
	if cover.key.is_empty() or busy: hint.emit("")
	else: hint.emit("E · выйти из укрытия" if _settings.lang=="ru" else "E · leave cover")

func _can_use_items() -> bool:
	return mode == "free" and not online and _entered and running and not controls_locked and cover.key.is_empty()

func _wheel_open() -> bool:
	return is_instance_valid(items) and items.wheel_open

func _cancel_items() -> void:
	if _holding_furniture(): world.furniture.release()
	if is_instance_valid(items): items.cancel()
	if is_instance_valid(player): player.look_blocked = false

func open_item_wheel() -> void:
	if _can_use_items() and is_instance_valid(items):
		if _holding_furniture(): world.furniture.release()
		items.open_touch()

func _holding_furniture() -> bool:
	return is_instance_valid(world) and is_instance_valid(world.furniture) and world.furniture.is_gripping()


# Shared by physical R / Shift+R and the scene's optional touch rotation control.
func is_holding_furniture() -> bool:
	return _holding_furniture()


func turn_active_furniture(direction: float) -> bool:
	if not _can_use_items() or _wheel_open() or not _holding_furniture() or not is_finite(direction) or is_zero_approx(direction):
		return false
	world.furniture.turn(direction)
	return true


func furniture_action_prompt(touch: bool) -> String:
	if not _can_use_items() or _wheel_open() or not is_instance_valid(world.furniture): return ""
	if _holding_furniture():
		if touch:
			return "Стик · двигать мебель   ·   Действие: отпустить" if _settings.lang=="ru" else "Stick · move furniture   ·   Use: release"
		return "Движение · толкать / тянуть   ·   R повернуть   ·   E отпустить" if _settings.lang=="ru" \
			else "Move · push / pull / slide   ·   R turn   ·   E release"
	if not world.furniture.can_grab(): return ""
	if touch: return "Действие · взяться за мебель" if _settings.lang=="ru" else "Use · grip furniture"
	return "E · взяться за мебель" if _settings.lang=="ru" else "E · grip furniture"


func item_input(event: InputEvent) -> bool:
	if not is_instance_valid(items): return false
	if not _can_use_items():
		_cancel_items()
		return false
	if _holding_furniture():
		if event is InputEventKey and event.pressed:
			var key: int = event.physical_keycode if event.physical_keycode else event.keycode
			if key == KEY_R:
				if not event.echo: turn_active_furniture(-1.0 if event.shift_pressed else 1.0)
				return true
			if key in [KEY_Q, KEY_P] and not event.echo: world.furniture.release()
		elif event is InputEventMouseButton and event.button_index in [MOUSE_BUTTON_LEFT, MOUSE_BUTTON_RIGHT]:
			return true
	return items.handle_input(event)

func _item_equipped(id: String) -> void:
	paper_armed = id == "plane"
	hint.emit(items.selection_hint())

func toggle_paper() -> void:
	if not _can_use_items() or _wheel_open(): return
	if _holding_furniture(): world.furniture.release()
	paper_armed = not paper_armed
	if is_instance_valid(items): items.set_item("plane" if paper_armed else "")
	if paper_armed:
		hint.emit("Самолётик · ЛКМ бросить · P убрать" if _settings.lang=="ru" else "Paper plane · click to throw · P to put away")
	else: hint.emit("")

func use_item(drop := false) -> bool:
	if not _can_use_items() or _wheel_open() or _holding_furniture(): return false
	if paper_armed:
		return not drop and throw_paper()
	if not is_instance_valid(items): return false
	return items.throw_ordinary(player.eyes.global_position,-player.eyes.global_basis.z,drop)

func throw_paper() -> bool:
	if not _can_use_items() or not paper_armed or _wheel_open() or _holding_furniture() or is_instance_valid(_paper): return false
	var origin := player.eyes.global_position
	var direction := -player.eyes.global_basis.z
	var start := origin + direction * 0.27 - Vector3.UP * 0.12
	var ray := PhysicsRayQueryParameters3D.create(origin,start,1|4)
	if not get_world_3d().direct_space_state.intersect_ray(ray).is_empty(): return false
	_paper = Paper.new()
	add_child(_paper)
	_paper.launch(start,direction)
	_paper.landed.connect(_paper_scored)
	paper_count += 1
	if is_instance_valid(items): items.item_view_gesture(&"release")
	_audio.contact(&"paper",start)
	return true

func _paper_scored(distance: float) -> void:
	var label := "Самолётик: %.1f м · Лучший: %.1f м" if _settings.lang=="ru" else "Paper plane: %.1f m · Best: %.1f m"
	var new_badge := ""
	if is_instance_valid(_progress):
		new_badge = _progress.observe_plane(distance)
		paper_record = _progress.best_plane
	_emit_progress_notice(label % [distance,paper_record],new_badge)

func _ball_notice(text: String) -> void:
	var new_badge := ""
	if is_instance_valid(_progress) and is_instance_valid(items) and running and not online:
		var state := items.activities
		var ids := _progress.observe_ball(state.bottle_phase,state.bottle_streak,state.tennis_streak,state.clean_streak)
		if not ids.is_empty(): new_badge = ids[-1]
	_emit_progress_notice(text,new_badge)

func _basket_scored(count: int) -> void:
	if not is_instance_valid(_progress) or not running or online: return
	var id := _progress.observe_basket(count)
	if not id.is_empty():
		_emit_progress_notice(("Корзины: %d" if _settings.lang=="ru" else "Baskets: %d") % count,id)

func _emit_progress_notice(text: String, new_badge: String) -> void:
	if new_badge.is_empty() or not is_instance_valid(_progress):
		hint.emit(text)
		return
	var en := _settings.lang == "en"
	hint.emit(text + "\n" + ("Achievement: " if en else "Достижение: ") + _progress.badge(new_badge,en))

func _lock(value: bool) -> void:
	controls_locked = value
	if value: _cancel_items()
	if is_instance_valid(player):
		player.enabled = running and not value and cover.key.is_empty() and network_movement
	lock_controls.emit(value)

func _stride(point: Vector3, sprinting: bool, landed := false) -> void:
	_audio.step(point,sprinting,player.crouched,landed,world.footstep_surface_at(point))
	director.noise(point,12.0 if sprinting else (1.6 if player.crouched else 3.2))

func _door_changed(_key: String, opened: bool, point: Vector3) -> void:
	_audio.door(point,opened)
	director.noise(point,10.0)
