extends "res://scripts/modes/mode.gd"
## The authority owns the two active crates, their flight and all points.
## Render only accepted poses: no second local physics impulse or client hit.
const CRATES := ["chaos-crate:blue", "chaos-crate:red"]
const BLUE := Color("48b5ff")
const RED := Color("fc6653")
const GOLD := Color("e7f47d")
const HOLD_MS := 90
const STEP := 0.52
const HALF_CRATE := 0.16
const GOAL_RADIUS := 1.35
const TOSS_MIN := 2.4
const CENTER := Vector3.UP * 0.92
var crates: Dictionary = {}
var records: Dictionary = {}
var rings: Array[Node3D] = []
var goals: Array[Vector3] = []
var lease := ""
var phase_id := ""
var pending := ""
var again_at := 0
var hold_at := 0
var notice := ""
var notice_until := 0
var next_hint := 0.0
var delivered := false
var landing := Vector3.INF
var lower_until := 0

func begin() -> void:
	show_action(KEY_Q, say("Бросок", "Throw"), _throw)

func _part(parent: Node3D, mesh: PrimitiveMesh, color: Color, offset := Vector3.ZERO) -> MeshInstance3D:
	var body := MeshInstance3D.new()
	body.mesh = mesh
	var paint := StandardMaterial3D.new()
	paint.albedo_color = color
	paint.emission_enabled = true
	paint.emission = color
	paint.emission_energy_multiplier = 0.24
	body.material_override = paint
	body.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	body.position = offset
	parent.add_child(body)
	return body

func _crate(index: int) -> Node3D:
	var box := Node3D.new()
	add_child(box)
	var team := BLUE if index == 0 else RED
	var shell := BoxMesh.new()
	shell.size = Vector3.ONE * 0.31
	_part(box, shell, team)
	for side in [-1, 1]:
		var band := BoxMesh.new()
		band.size = Vector3(0.031,0.318,0.318)
		_part(box, band, Color("203036"), Vector3.RIGHT * side * 0.093)
		var tag := BoxMesh.new()
		tag.size = Vector3(0.094,0.03,0.005) if index == 0 else Vector3(0.03,0.094,0.005)
		_part(box, tag, Color.WHITE, Vector3.FORWARD * side * 0.157)
	return box

func _goal(point: Vector3, radius: float, index: int) -> void:
	if not point.is_finite():
		return
	var group := Node3D.new()
	add_child(group)
	group.global_position = point + Vector3.UP * 0.022
	var rim := TorusMesh.new()
	rim.inner_radius = radius - 0.055
	rim.outer_radius = radius
	rim.rings = 48
	rim.ring_segments = 6
	_part(group, rim, GOLD)
	var title := Label3D.new()
	group.add_child(title)
	title.position.y = 0.54
	title.text = str(index+1) if index >= 0 else say("ЦЕЛЬ","GOAL")
	title.font_size = 54
	title.pixel_size = 0.005
	title.modulate = GOLD
	title.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	rings.append(group)
	goals.append(point)

func _reset() -> void:
	for item: Node3D in crates.values():
		item.queue_free()
	for ring in rings:
		ring.queue_free()
	rings.clear()
	goals.clear()
	crates.clear()
	records.clear()
	lease = ""
	pending = ""
	hold_at = 0
	landing = Vector3.INF
	notice_until = 0
	again_at = 0

func _dark(index: int) -> bool:
	return index in state.get("done", [])

func _circuit() -> Dictionary:
	return state.get("chaosCircuit", {})

func _allowed() -> bool:
	return state.get("phase") == "round" and not state.get("myCover") and not state.get("myFall") and not state.get("myShove") and not state.get("carryPartner")

func update_room() -> void:
	var phase: String = state.get("phase","")
	if phase == "final":
		_reset()
		var message := say("Ничья", "Draw")
		match state.get("winner"):
			"blue": message = say("Победа синих", "Blue wins")
			"red": message = say("Победа красных", "Red wins")
			"abandoned": message = say("Матч прерван", "Match interrupted")
		outcome(message + "    " + _score())
		return
	if phase not in ["prep", "round"]:
		return
	var circuit := _circuit()
	var current := "%d:%d:%d" % [state.round,circuit.get("lap",0),state.get("itemReset",0)]
	if current != phase_id:
		_reset()
		phase_id = current
		delivered = state.has("chaosDelivery")
		if circuit.has("goal"):
			_goal(position3(circuit.goal), GOAL_RADIUS, -1)
		elif delivered:
			_goal(marker("task.%d" % int(state.chaosDelivery)), 1.45, -1)
		else:
			# Legacy room compatibility: a checkpoint beacon, not a Hunt task.
			for i in mini(8, int(state.get("panels",0))):
				_goal(marker("task.%d" % i), 0.73, i)
	for i in rings.size():
		rings[i].visible = delivered or not circuit.is_empty() or not _dark(i)
	records.clear()
	lease = ""
	for entry: Dictionary in state.get("items",[]):
		var key: String = entry.get("id","")
		if key not in CRATES or not entry.get("p") is Array or entry.p.size() != 3:
			continue
		var target := position3(entry.p)
		if not target.is_finite():
			continue
		records[key] = entry
		if not crates.has(key):
			crates[key] = _crate(CRATES.find(key))
			crates[key].global_position = target
		if entry.get("owner") == me:
			lease = key
	for key in crates.keys():
		if not records.has(key):
			crates[key].queue_free()
			crates.erase(key)
	if (pending == "grab" and not lease.is_empty()) or (pending in ["drop","throw"] and lease.is_empty()):
		pending = ""
	if lease.is_empty() or not _allowed():
		landing = Vector3.INF
	enabled(KEY_Q, _allowed() and not lease.is_empty() and not landing.is_finite())
	_describe()

func _nearest() -> String:
	var best := ""
	var distance := 2.18
	var chest := player.global_position + Vector3.UP * 1.10
	for key: String in records:
		var item: Dictionary = records[key]
		if item.get("owner") or item.get("state") != "idle":
			continue
		var pos := position3(item.p)
		if pos.distance_to(chest) >= distance or not clear(chest,pos):
			continue
		if -camera.global_basis.z.dot((pos-camera.global_position).normalized()) < 0.16:
			continue
		distance = pos.distance_to(chest)
		best = key
	return best

func _next_goal() -> int:
	var distance := INF
	var near := -1
	for i in rings.size():
		if rings[i].visible and goals[i].distance_to(player.global_position) < distance:
			distance = goals[i].distance_to(player.global_position)
			near = i
	return near

func _inside(index: int) -> bool:
	var p := player.global_position + Vector3.UP * 1.18
	return index >= 0 and p.distance_to(goals[index] + CENTER) < 1.90 and clear(p, goals[index] + CENTER)

func _cancel_drop() -> void:
	landing = Vector3.INF
	notice = say("Нужно свободное место на полу", "Find a clear place on the floor")
	notice_until = now_ms() + 950

func _drop() -> void:
	# The authority settles a dropped crate at the submitted centre, without
	# simulating a fall. Lower it in accepted steps instead of leaving it afloat.
	var aim := player.global_position + Vector3.UP * 1.25 - player.global_basis.z * 0.88
	var query := PhysicsRayQueryParameters3D.create(aim, aim + Vector3.DOWN * 1.8, 1 | 4)
	var floor_hit := get_world_3d().direct_space_state.intersect_ray(query)
	if floor_hit.is_empty() or floor_hit.normal.y < 0.92:
		_cancel_drop()
		return
	landing = floor_hit.position + Vector3.UP * HALF_CRATE
	lower_until = now_ms() + 1200
	_packet(lease,"drop")

func _packet(key: String, verb: String) -> void:
	if not records.has(key) or not _allowed():
		return
	var at := now_ms()
	var pos := position3(records[key].p)
	var facing := -camera.global_basis.z
	if verb != "grab":
		# Keep each step within the authority's motion budget even if the
		# carrier turns abruptly or a packet was lost.
		var desired := camera.global_position + facing * 0.88 - Vector3.UP * 0.35
		var lowering := verb == "drop"
		if lowering:
			desired = landing
		var next := pos.move_toward(desired, STEP)
		var reachable := clear(pos, next) and clear(player.global_position + Vector3.UP, next)
		if lowering:
			if not reachable or at > lower_until or player.global_position.distance_to(landing) > 2.1:
				_cancel_drop()
				return
			if not next.is_equal_approx(landing):
				verb = "hold"
			else:
				landing = Vector3.INF
		if reachable:
			pos = next
	var packet := {"type":"item","id":key,"action":verb,"pose":[pos.x,pos.y,pos.z,0,0,0,1]}
	if not _circuit().is_empty():
		packet.lap = int(_circuit().lap)
	if verb == "throw":
		var v := facing.normalized() * 6.95
		packet.velocity = [v.x,v.y,v.z]
	if verb != "hold":
		again_at = at + 480
		pending = verb
	hold_at = at + HOLD_MS
	command.emit(packet)

func _throw() -> void:
	if pending == "" and lease != "" and not landing.is_finite():
		_packet(lease,"throw")

func use() -> bool:
	if not _allowed():
		return false
	if pending != "" or landing.is_finite():
		return true
	if lease != "":
		_drop()
		return true
	var key := _nearest()
	if key != "":
		_packet(key, "grab")
		return true
	if _circuit().is_empty() and not delivered:
		var index := _next_goal()
		if _inside(index):
			if now_ms() >= again_at:
				again_at = now_ms() + 280
				command.emit({"type":"panel","index":index})
			return true
	return false

func _score() -> String:
	return say("Синие", "Blue") + "  %d : %d  " % [state.get("blue",0),state.get("red",0)] + say("Красные","Red")

func _circuit_hint(circuit: Dictionary, index: int) -> String:
	var toss: bool = circuit.kind == "toss"
	if lease == "" or index < 0:
		return say("Брось с 2,4 м или дальше", "Toss from 2.4 m or more") if toss else say("Доставь любой ящик", "Deliver either crate")
	if landing.is_finite():
		return say("Опускаешь ящик…","Lowering crate…")
	# Scoring uses horizontal distance from the crate, not from the player.
	# This is a range hint only. Flight, obstructions and points are server-owned.
	var to_goal := goals[index] - position3(records[lease].p)
	var meters := Vector2(to_goal.x,to_goal.z).length()
	if not toss:
		return say("В круге · E положить", "In ring · E drop") if meters <= GOAL_RADIUS else say("Неси в круг · E положить", "Carry to ring · E drop")
	if meters < TOSS_MIN:
		return say("Отойди: ящик %.1f / 2,4 м", "Step back: crate %.1f / 2.4 m") % meters
	return say("Q бросить · ящик %.1f м", "Q throw · crate %.1f m") % meters

func _describe() -> void:
	var own := say("Синие", "Blue") if state.get("team") == "blue" else say("Красные","Red")
	var title := clock_label(int(state.get("seconds",0))) + "   " + _score() + "    ·    " + own
	var circuit := _circuit()
	var hint_text := ""
	var index := _next_goal()
	if not circuit.is_empty():
		hint_text = "%d/2  " % circuit.lap
		hint_text += _circuit_hint(circuit,index)
		title += say("   ·   Я: %d очк. / %d передач", "   ·   Me: %d pts / %d assists") % [circuit.get("points",0),circuit.get("assists",0)]
	elif delivered:
		hint_text = say("Свой ящик в круг", "Bring your crate to the ring")
	else:
		hint_text = say("Эстафета", "Relay") if state.has("chaosCheckpoint") else say("Захват точек", "Checkpoints")
	if index >= 0:
		hint_text += " %s %d%s" % [bearing(goals[index]), roundi(player.global_position.distance_to(goals[index])),say("м","m")]
	if notice_until > now_ms():
		hint_text = notice
	elif state.get("phase") == "round":
		if lease != "":
			if circuit.is_empty() or circuit.kind == "toss":
				hint_text += say("   ·   E положить", "   ·   E drop")
			if circuit.has("lease"):
				hint_text += " %d%s" % [circuit.lease,say("с","s")]
		elif _nearest() != "":
			hint_text += say("   ·   E взять", "   ·   E grab")
		elif circuit.is_empty() and not delivered and _inside(index):
			hint_text += say("   ·   E отметить", "   ·   E claim")
		elif not records.is_empty():
			var key := "chaos-crate:" + str(state.get("team",""))
			if records.has(key):
				hint_text += say("   ·   Ящик ", "   ·   Crate ") + bearing(position3(records[key].p))
	show_hint(title + "\n" + hint_text)

func handle_event(message: Dictionary) -> void:
	if message.get("action") == "item-reject" or (message.get("intent") == "item" and not message.get("accepted", true)):
		pending = ""
		landing = Vector3.INF
		notice = say("Не получилось. Подойди ближе.", "Can't reach. Move closer.")
		notice_until = now_ms() + 800

func _physics_process(delta: float) -> void:
	if ended or state.get("phase") != "round":
		return
	for key: String in records:
		var prop: Node3D = crates[key]
		var target := position3(records[key].p)
		prop.global_position = target if prop.global_position.distance_to(target) > 1.2 else prop.global_position.lerp(target, 1.0-exp(-delta*24.0))
	if now_ms() >= again_at:
		pending = ""
	if _allowed() and lease != "" and pending == "" and now_ms() >= hold_at:
		_packet(lease, "drop" if landing.is_finite() else "hold")
	next_hint -= delta
	if next_hint <= 0.0:
		next_hint = 0.18
		_describe()
