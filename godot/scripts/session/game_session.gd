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
const Sounds := preload("res://scripts/modes/mode_sound.gd")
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
var _step: AudioStreamPlayer3D
var _door: AudioStreamPlayer3D
var cover := Cover.new()
var network_movement := true
var paper_armed := false
var paper_count := 0
var paper_record := 0.0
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
	# The loading UI covers the viewport. Keep streaming and physics running,
	# but avoid rasterizing an incomplete school through the menu camera.
	world.hide()
	add_child(world)
	var end := Time.get_ticks_msec() + 45000
	while is_inside_tree() and not world.is_ready_for_play():
		if not world.assets.error_message.is_empty() or Time.get_ticks_msec() > end:
			load_failed.emit(world.assets.error_message)
			return
		await get_tree().process_frame
	if not is_inside_tree(): return
	player = PLAYER.instantiate() as Player
	add_child(player)
	var forward: Vector3 = world.marker_directions.get(world.assets.manifest.map.defaultSpawnId, Vector3.FORWARD)
	player.spawn(world.spawn_point(), atan2(-forward.x,-forward.z), asin(clampf(forward.y,-1.0,1.0)))
	director = DIRECTOR.instantiate() as Director
	add_child(director)
	director.hint.connect(hint.emit)
	director.finished.connect(finished.emit)
	director.lock_controls.connect(_lock)
	_step = Sounds.emitter(self, Sounds.sample(92.0,0.15,0.72), 12.0)
	_door = Sounds.emitter(self, Sounds.sample(138.0,0.3,0.43), 14.0)
	player.stride.connect(_stride)
	player.landed.connect(func(point: Vector3) -> void: _stride(point,true))
	world.door_changed.connect(_door_changed)
	director.setup(mode,world,player,player.eyes,_settings.lang,online)
	if mode == "free" and not online:
		_after_hours = AfterHours.new()
		add_child(_after_hours)
		_after_hours.configure(player.eyes,randi())
	apply_settings()
	await get_tree().physics_frame
	if not is_inside_tree(): return
	world.show()
	_entered = true
	ready_to_play.emit()

func _process(_dt: float) -> void:
	if _entered and is_instance_valid(world) and not world.assets.error_message.is_empty():
		_entered = false
		load_failed.emit(world.assets.error_message)
		return
	if _entered and is_instance_valid(player):
		player.enabled = running and not controls_locked and cover.key.is_empty() and network_movement
		world.track(director.stream_focus(player.global_position))
		if running: world.update_spill(player.eyes.global_position)
		if is_instance_valid(_after_hours): _after_hours.quiet = not cover.key.is_empty()

func apply_settings() -> void:
	if not is_instance_valid(player): return
	player.reduced = _settings.reduced
	player.sensitivity = _settings.sensitivity * 0.01
	player.eyes.fov = _settings.fov if cover.key.is_empty() or cover.actual_vents else 40.0
	world.assets.set_reflections(_settings.quality > 0)
	if is_instance_valid(_after_hours): _after_hours.level = mini(_settings.intensity,1) if _settings.reduced else _settings.intensity

func set_running(value: bool) -> void:
	running = value
	if is_instance_valid(player):
		player.enabled = value and not controls_locked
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
	if not _entered or not running or controls_locked: return false
	if not cover.key.is_empty():
		if online:
			return transport != null and transport.has_method("use_cover") and transport.use_cover()
		cover.exit()
		apply_settings()
		hint.emit("")
		return true
	if online and not network_movement: return false
	if director.use(): return true
	var pos := player.eyes.global_position
	var direction := -player.eyes.global_basis.z
	if mode == "free" and not online and world.toggle_classroom(pos, direction):
		var on := world.assets.classroom_on
		hint.emit(("Свет включён" if on else "Свет выключен") if _settings.lang == "ru" else ("Lights on" if on else "Lights off"))
		return true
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
	if not is_instance_valid(player) or not cover.set_confirmed(world,player,next): return false
	if not next.is_empty():
		hint.emit("E · выйти из укрытия" if _settings.lang=="ru" else "E · leave cover")
	else:
		apply_settings()
		hint.emit("")
	return true

func toggle_paper() -> void:
	if mode != "free" or not _entered or not running or controls_locked or not cover.key.is_empty(): return
	paper_armed = not paper_armed
	if paper_armed:
		hint.emit("Самолётик · ЛКМ бросить · P убрать" if _settings.lang=="ru" else "Paper plane · click to throw · P to put away")
	else: hint.emit("")

func throw_paper() -> void:
	if not paper_armed or not running or controls_locked or not cover.key.is_empty() or is_instance_valid(_paper): return
	var origin := player.eyes.global_position
	var direction := -player.eyes.global_basis.z
	var start := origin + direction * 0.27 - Vector3.UP * 0.12
	var ray := PhysicsRayQueryParameters3D.create(origin,start,1|4)
	if not get_world_3d().direct_space_state.intersect_ray(ray).is_empty(): return
	_paper = Paper.new()
	add_child(_paper)
	_paper.launch(start,direction)
	_paper.landed.connect(_paper_scored)
	paper_count += 1

func _paper_scored(distance: float) -> void:
	paper_record = maxf(distance,paper_record)
	var label := "Самолётик: %.1f м · Лучший: %.1f м" if _settings.lang=="ru" else "Paper plane: %.1f m · Best: %.1f m"
	hint.emit(label % [distance,paper_record])

func _lock(value: bool) -> void:
	controls_locked = value
	if is_instance_valid(player): player.enabled = running and not value
	lock_controls.emit(value)

func _stride(point: Vector3, sprinting: bool) -> void:
	_step.global_position = point + Vector3.UP * 0.15
	_step.volume_db = -7.0 if sprinting else (-21.0 if player.crouched else -13.0)
	_step.pitch_scale = 1.11 if sprinting else 0.98
	if not OS.has_feature("web") or running: _step.play()
	director.noise(point,12.0 if sprinting else (1.6 if player.crouched else 3.2))

func _door_changed(_key: String, _opened: bool, point: Vector3) -> void:
	_door.global_position = point
	_door.play()
	director.noise(point,10.0)
