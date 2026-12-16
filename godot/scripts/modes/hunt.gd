extends "res://scripts/modes/mode.gd"
## A local round and the room share the same presentation, input and tasks.
## Only solo advances its clock, controls an AI or awards a completed panel.
const Rules := preload("res://scripts/modes/station_rules.gd")
const Sheet := preload("res://scripts/modes/station_view.gd")
const Monitor := preload("res://scripts/modes/monitor_ai.gd")
const Sound := preload("res://scripts/modes/mode_sound.gd")
const PANEL := preload("res://scenes/modes/ObjectivePanel.tscn")
const LAYOUTS := [[0, 4, 2], [3, 2, 6], [0, 7, 2], [6, 5, 3]]
const PREP := 10.0
const ROUND := 180.0
const CENTER := Vector3.UP * 0.92
const LAMP := ["e2bd4e", "ace500", "83d8ff", "ff8a5c", "c58cff", "5ce0b0", "ff6f9a", "f2f2f2"]

static var first_solo := true
var head_start := PREP
var monitor: Monitor
var sheet := Sheet.new()
var panels: Array[Node3D] = []
var done: Array[int] = []
var run_seed := 0
var opening := -1
var active := -1
var opened_at := 0
var lid_sent := false
var hold := false
var progress: Dictionary = {}
var saves: Dictionary = {}
var pending_until := 0
var replay_until := 0
var refresh_in := 0.0
var click: AudioStreamPlayer3D
var clank := Sound.sample(537, 0.32, 0.37)
var buzz := Sound.sample(225, 0.42, 0.83)
var caught := false

func begin() -> void:
	hud.add_child(sheet)
	sheet.setup(english)
	sheet.key_pressed.connect(_press)
	sheet.cancel.connect(_close)
	sheet.replay.connect(func() -> void: replay_until = now_ms() + 1850)
	click = Sound.emitter(self, clank, 10.0)
	if online:
		show_action(KEY_Q, say("Рывок", "Rush"), _send.bind("rush"))
		show_action(KEY_R, say("Слушать", "Listen"), _send.bind("listen"))
		show_action(KEY_M, say("Отметить", "Mark"), _send.bind("mark"))
		return
	run_seed = int(get_meta("run_seed", randi_range(0, 65535)))
	if first_solo:
		head_start += 3.0
		first_solo = false
	state = {"phase":"prep", "seconds":int(head_start), "quota":3, "role":"student"}
	_make_panels(3)
	if panels.size() < 3 or not marker("hunter").is_finite():
		outcome(say("Не найдены метки арены", "Arena markers unavailable"))
		return
	monitor = Monitor.new()
	add_child(monitor)
	var patrol := PackedVector3Array()
	for station in panels:
		patrol.append(station.global_position)
	patrol.append(world.call("spawn_point"))
	monitor.setup(world, marker("hunter"), patrol)

func _make_panels(count: int) -> void:
	for i in range(panels.size(), mini(count, 8)):
		var anchor: int = i if online else LAYOUTS[run_seed % LAYOUTS.size()][i]
		var point := marker("task.%d" % anchor)
		if not point.is_finite():
			break
		var station := PANEL.instantiate() as Node3D
		add_child(station)
		station.global_position = point
		station.rotation.y = PI / 2.0
		station.get_node("Number").text = "%02d" % (i + 1)
		station.get_node("Back").text = "%02d" % (i + 1)
		var lamp := StandardMaterial3D.new()
		lamp.albedo_color = Color(LAMP[i])
		lamp.emission_enabled = true
		lamp.emission = Color(LAMP[i])
		lamp.emission_energy_multiplier = 0.6
		station.get_node("Lamp").material_override = lamp
		panels.append(station)

func _dim(index: int) -> void:
	if index < 0 or index >= panels.size():
		return
	var lamp: StandardMaterial3D = panels[index].get_node("Lamp").material_override
	lamp.emission_enabled = false
	lamp.albedo_color = Color("28443f")
	for side in ["Number", "Back"]:
		panels[index].get_node(side).text = "OK"

func _send(action: String) -> void:
	command.emit({"type": action})

func _packet(action: String, index: int) -> void:
	command.emit({"type": action, "index": index})

func _hidden() -> bool:
	return state.get("myCover") is String if online else player.get_meta("hidden_in_cover", false) == true

func _opened(index: int) -> bool:
	if not online:
		return saves.has(index)
	for value in state.get("openLids", []):
		if int(value) == index:
			return true
	return false

func _student() -> bool:
	return state.get("role") == "student" and not caught and not _hidden() and not state.get("myFall") and not state.get("myShove")

func _near() -> int:
	var best := -1
	var reach := 1.90
	var origin := player.global_position + Vector3.UP * 1.18
	for i in panels.size():
		if i in done:
			continue
		var target := panels[i].global_position + CENTER
		var distance := target.distance_to(origin)
		if distance < reach and clear(origin, target) and clear(camera.global_position, target):
			best = i
			reach = distance
	return best

func use() -> bool:
	if ended or not _student() or state.get("phase") != "round":
		return false
	if active >= 0 or opening >= 0:
		_close()
		return true
	var index := _near()
	if index < 0:
		return false
	if _opened(index):
		_open(index)
		return true
	opening = index
	opened_at = now_ms()
	hold = Input.is_physical_key_pressed(KEY_E)
	lid_sent = false
	if online:
		_packet("lid", index)
	_feedback(index, false)
	return true

func _feedback(index: int, miss: bool) -> void:
	click.global_position = panels[index].global_position + CENTER
	click.stop()
	click.stream = buzz if miss else clank
	click.max_distance = 20.0 if miss else 8.0
	if DisplayServer.get_name() != "headless":
		click.play()
	noise(click.global_position, click.max_distance)

func noise(point: Vector3, radius: float) -> void:
	if monitor and state.phase == "round" and not ended:
		monitor.hear(point, radius)

func _task(index: int, stage: int) -> Dictionary:
	var classic := online and not state.has("huntSteps")
	var steps: Dictionary = state.get("huntSteps", {})
	var sync: bool = not online or steps.get("sync", false)
	return Rules.task(run_seed, index, stage, sync, classic, not classic or state.get("huntTaskSet", 0) == 1)

func _open(index: int) -> void:
	if online and state.has("huntSteps"):
		var server_state: Dictionary = state.huntSteps.states.get(str(index), {})
		if server_state.is_empty():
			return
		progress = server_state
	elif saves.has(index):
		progress = saves[index]
	else:
		progress = Rules.open(_task(index, 0), now_ms())
	active = index
	opening = -1
	pending_until = 0
	replay_until = 0
	lock_controls.emit(true)
	_render()

func _close() -> void:
	if online and opening >= 0 and not lid_sent:
		_packet("lid-cancel", opening)
	opening = -1
	if active >= 0:
		if not online and active not in done:
			saves[active] = progress
		active = -1
		sheet.hide()
		lock_controls.emit(false)
	refresh_in = 0.0

func _render() -> void:
	if active < 0:
		return
	var now := now_ms()
	var task := _task(active, int(progress.stage))
	sheet.render(active, task, progress, now, me, now < pending_until, now < replay_until)

func _press(key: int) -> void:
	var now := now_ms()
	if active < 0 or ended or now < pending_until or now < replay_until or now < int(progress.readyAt):
		return
	if online and state.has("huntSteps"):
		command.emit({"type":"panel", "index":active, "revision":int(progress.revision), "input":key})
		pending_until = now + 1100
		return
	var task := _task(active, int(progress.stage))
	var next := Rules.step(task, progress, key, now, me)
	if next.is_empty():
		return
	if next.miss:
		_feedback(active, true)
		if online:
			_packet("spark", active)
	if next.stage < task.stages:
		progress = next
		return
	if online:
		# Legacy v1 takes a whole array. The server still decides the result.
		command.emit({"type":"panel", "index":active, "switches":progress.inputs + [key]})
		pending_until = now + 1300
		return
	done.append(active)
	_dim(active)
	_close()
	if done.size() >= int(state.quota):
		outcome(say("Свет включён! Щитки 3 / 3", "Lights on! Panels 3 / 3"))

func _lid_step() -> void:
	if opening < 0:
		return
	var time := now_ms() - opened_at
	if not lid_sent and hold and not Input.is_physical_key_pressed(KEY_E):
		_close()
		return
	var duration := 2000
	if online and state.has("lidHold") and state.lidHold.index == opening:
		duration = int(1000 * state.lidHold.seconds)
	if time >= duration and not lid_sent:
		if online:
			lid_sent = true
			_packet("lid-ready", opening)
		else:
			_open(opening)
	elif time > duration + 2100:
		_close()

func handle_event(packet: Dictionary) -> void:
	if packet.get("type") != "command-ack" or packet.get("accepted", true):
		return
	match packet.get("intent"):
		"lid", "lid-ready":
			if opening >= 0:
				lid_sent = true
				_close()
		"panel":
			pending_until = 0
			if active >= 0 and not state.has("huntSteps"):
				_close()

func update_room() -> void:
	if "max_speed" in player:
		var rush := float(state.get("rush",0)) > 10
		var pace := 6.0 if rush else 3.6
		var is_monitor: bool = state.get("role") == "monitor"
		player.set("max_speed", pace if is_monitor else 5.65)
		if "forced_speed" in player:
			player.set("forced_speed", pace if is_monitor else 0.0)
	if state.get("phase") == "final":
		_close()
		var result := say("Победа Дежурного", "Hall Monitor wins")
		match state.get("winner"):
			"students": result = say("Свет включён! Ученики победили", "Lights on! Students win")
			"abandoned": result = say("Матч прерван", "Match interrupted")
		outcome(result + "   %d / %d" % [state.get("done", []).size(), state.get("quota", 3)])
		return
	_make_panels(int(state.get("panels", 0)))
	caught = me in state.get("caught", [])
	var hunting: bool = state.get("role") == "monitor" and state.get("phase") == "round"
	enabled(KEY_Q, hunting and state.get("rush", 1) == 0)
	enabled(KEY_R, hunting and state.get("listen", 1) == 0)
	enabled(KEY_M, caught and state.get("mark", 1) == 0)
	for n in state.get("done", []):
		if int(n) not in done:
			done.append(int(n))
			_dim(int(n))
	run_seed = int(state.get("huntSteps", {}).get("seed", state.get("round", 0)))
	if not _student() or state.get("phase") != "round" or active in done or opening in done:
		_close()
		return
	if opening >= 0 and _opened(opening):
		_open(opening)
	if active >= 0 and state.has("huntSteps"):
		var remote: Dictionary = state.huntSteps.states.get(str(active), {})
		if remote.is_empty():
			_close()
		elif int(remote.revision) != int(progress.revision):
			progress = remote
			pending_until = 0
			if progress.miss:
				_feedback(active, true)
	elif active >= 0 and pending_until > 0 and now_ms() >= pending_until:
		_close()

func _describe() -> void:
	var phase: String = state.get("phase", "")
	if phase not in ["prep", "round"]:
		return
	var time := clock_label(int(state.seconds))
	var score := "%d/%d" % [done.size(), int(state.get("quota", 3))]
	if caught:
		show_hint(time + say("   Наблюдение  ·  Отметь Дежурного для команды", "   Spectating  ·  Mark the Monitor for your team"))
		return
	if state.get("role") == "monitor":
		var message := say("Жди старта", "Wait for the start") if phase == "prep" else say("Найди учеников", "Find the students")
		for point in state.get("heard", []):
			message += "   " + say("Шум", "Noise") + " " + bearing(position3(point))
		for index in state.get("sparks", []):
			if int(index) < panels.size():
				message += "  №%d " % (int(index) + 1) + bearing(panels[int(index)].global_position)
		show_hint(time + "    " + score + "    " + message)
		return
	var prefix := time + "   " + say("Щитки ", "Panels ") + score
	if _hidden():
		show_hint(prefix + say("   ·   В укрытии", "   ·   Hidden"))
		return
	if opening >= 0:
		var hold_ms := float(state.get("lidHold", {}).get("seconds", 2.0)) * 1000.0
		show_hint(prefix + say("    Крышка ", "    Lid ") + "%d%%" % clampi(roundi(100.0 * (now_ms() - opened_at) / hold_ms), 0, 100))
		return
	if active >= 0:
		show_hint(prefix)
		return
	var near := _near()
	var detail := ""
	if phase == "round" and near >= 0:
		detail = say("E   Открыть №", "E   Open #") if _opened(near) else say("Удерживай E у №", "Hold E at #")
		detail += str(near + 1)
	else:
		if phase == "prep":
			detail = say("Фора  ", "Head start  ")
		for i in panels.size():
			if i not in done:
				var p := panels[i].global_position
				detail += "  %d %s %d%s" % [i + 1, bearing(p), roundi(p.distance_to(player.global_position)), say("м", "m")]
	if monitor and monitor.mood == Monitor.State.CHASE:
		detail += say("   ·   Погоня", "   ·   Chase")
	if state.get("marked") is Array:
		detail += "   " + say("Дежурный ", "Monitor ") + bearing(position3(state.marked))
	show_hint(prefix + "    " + detail)

func _physics_process(delta: float) -> void:
	if ended or state.is_empty():
		return
	elapsed += delta
	if not online:
		state.phase = "prep" if elapsed < head_start else "round"
		state.seconds = ceili((head_start if elapsed < head_start else head_start + ROUND) - elapsed)
		if state.seconds <= 0:
			_close()
			outcome(say("Время вышло. Щитки ", "Time is up. Panels ") + "%d / 3" % done.size())
			return
		if elapsed >= head_start:
			var running := player.is_on_floor() and Vector2(player.velocity.x, player.velocity.z).length() > 3.6
			if monitor.advance(delta, camera.global_position, player.global_position, _hidden(), running):
				_close()
				outcome(say("Дежурный поймал тебя. Щитки ", "Caught by the Monitor. Panels ") + "%d / 3" % done.size())
				return
	if opening >= 0 or active >= 0:
		if not _student() or _near() != maxi(opening, active):
			_close()
		_lid_step()
	refresh_in -= delta
	if refresh_in <= 0.0:
		refresh_in = 0.09 if active >= 0 else 0.16
		_render()
		_describe()
