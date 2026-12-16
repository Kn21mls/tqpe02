extends "res://scripts/modes/mode.gd"
## Room-controlled filming. The client can request a shot, never manufacture
## a recording, a witness, a score, or its playback start.
const Finder := preload("res://scripts/modes/finder.gd")
const SHOTS := [KEY_1,KEY_2,KEY_3,KEY_4,KEY_5,KEY_6]
var finder := Finder.new()
var ops: Dictionary = {}
var host := false
var reviewing := false
var clip: Dictionary = {}
var last_pull := -2000
var request_id := -1
var notice := ""
var notice_until := 0

func begin() -> void:
	add_child(finder)
	finder.setup(world,hud)
	show_action(KEY_V, "REC", _record)
	show_action(KEY_R, say("Поднять", "Raise"), _device)
	show_action(KEY_F, say("Передать","Pass"), _handoff)
	show_action(KEY_Q, say("Помахать", "Wave"), _wave)
	show_action(KEY_X, say("Просмотр","Review"), _send.bind("review"))
	show_action(KEY_Z, say("Экран","Screen"), _zoom)
	show_action(KEY_Y, say("Итоги","Results"), _finish)
	for i in SHOTS.size():
		show_action(SHOTS[i], "▶", _select.bind(i))

func apply_snapshot(snapshot: Dictionary, my_id: String) -> void:
	host = snapshot.get("owner","") == my_id
	super(snapshot,my_id)

func _send(verb: String) -> void:
	command.emit({"type":"operators-"+verb})

func _record() -> void:
	if ops.get("holder") == null:
		_send("claim")
	elif ops.holder == me:
		_send("stop" if ops.get("recording") else "record")

func _wave() -> void:
	command.emit({"type":"emote","emote":"wave"})

func _device() -> void:
	command.emit({"type":"operators-device","target":"held" if ops.device == "raised" else "raised"})

func _handoff() -> void:
	_send("accept" if ops.get("handoff") is Dictionary and ops.handoff.to == me else "nearest")

func _select(index: int) -> void:
	if reviewing and index < ops.clips.size():
		command.emit({"type":"operators-play","clip":int(ops.clips[index].id)})

func _zoom() -> void:
	finder.copy.visible = not finder.copy.visible

func _result() -> String:
	var result: Dictionary = ops.get("result",{})
	return "NIS Tube   ·   %d %s   ·   %d %s" % [result.get("score",0),say("очков","pts"),result.get("simulatedViews",0),say("просмотров в игре","simulated views")]

func _finish() -> void:
	if not reviewing:
		return
	if world.has_method("apply_doors"):
		world.call("apply_doors", state.get("doorsOpen",[]),true)
	outcome(_result())

func _button(key: Key, title: String) -> void:
	enabled(key,true)
	actions[key].text = OS.get_keycode_string(key) + "   " + title

func _theater() -> void:
	if not reviewing:
		reviewing = true
		lock_controls.emit(true)
		player.hide()
		var board := "screen.305.board"
		var direction: Vector3 = world.get("marker_directions").get(board,Vector3.FORWARD)
		finder.seat(marker(state.get("screeningSeat","")),marker(board),direction)
	enabled(KEY_Y,true)
	enabled(KEY_Z, finder.cinema != null and not ops.clips.is_empty())
	for i in mini(ops.clips.size(),6):
		var take: Dictionary = ops.clips[i]
		_button(SHOTS[i], "▶   %d %s   %0.1f%s" % [take.score,say("оч.","pts"),take.duration/1000.0,say("с","s")])
	var line := say("Выбери дубль для всех","Pick a take for everyone")
	if ops.clips.is_empty():
		line = say("Нет дублей. Снимай от 0,5 с.","No clips. Film for at least 0.5 s.")
	if ops.get("view") is Dictionary:
		var index := int(ops.view.clip)
		line = say("Дубль ","Take ") + str(index)
		if index != int(clip.get("id",-1)) and now_ms()-last_pull >= 1100:
			last_pull = now_ms()
			request_id = index
			command.emit({"type":"operators-clip","clip":index})
	show_hint(_result()+"\n"+(notice if now_ms() < notice_until else line))

func update_room() -> void:
	for key in actions:
		enabled(key,false)
	if not state.get("operators") is Dictionary:
		return
	ops = state.operators
	if ops.get("version") != 1:
		outcome(say("Несовместимая версия камеры","Incompatible camera version"))
		return
	if ops.phase == "review":
		_theater()
		return
	var mine: bool = ops.holder == me
	var incoming: bool = ops.handoff is Dictionary and ops.handoff.to == me
	if ops.holder == null:
		_button(KEY_V,say("Взять телефон","Claim phone"))
	elif mine and (ops.takeCount < 6 or ops.recording):
		_button(KEY_V,say("Стоп","Stop") if ops.recording else "REC")
	if mine and not ops.recording and not ops.passing:
		_button(KEY_R,say("Опустить","Lower") if ops.device == "raised" else say("Поднять","Raise"))
	if incoming or (mine and not ops.passing and not ops.recording):
		_button(KEY_F,say("Принять","Accept") if incoming else say("Передать","Pass"))
	enabled(KEY_Q,not mine)
	enabled(KEY_X,host)
	var line := say("Сними прыжок и жест напарника","Film a teammate jumping or waving") if mine else say("Попади в кадр. Прыгни или помаши","Get in frame. Jump or wave")
	if ops.recording and mine:
		line = say("Удерживай напарника в кадре 3 с","Hold a teammate in frame for 3 s") if not ops.get("locked") else say("Фокус пойман. Сними трюк","Locked. Film a stunt")
		line = "REC %0.1f / 24   ·   " % (ops.recording.elapsed/1000.0) + line
	elif ops.get("assignment") is Dictionary and mine:
		match ops.assignment.get("angleCue"):
			"move": line = say("Смени ракурс: отойди на 3 м или передай телефон","Move 3 m or hand over the phone")
			"reverse": line = say("Теперь сними первого оператора","Film the first camera operator")
	if ops.handoff:
		line = say("Прими телефон. Оставайся рядом.","Accept the phone. Stay close.") if incoming else say("Жди подтверждения","Waiting for confirmation")
	var title := clock_label(int(state.get("seconds",0))) + "    ·    %d / 6" % ops.takeCount
	if ops.get("assignment") is Dictionary:
		title += "    ·    %d / %d %s" % [ops.assignment.get("views",0), ops.target.get("amount",0),say("просм.","views")]
	show_hint(title+"\n"+(notice if now_ms() < notice_until else line))

func _valid_clip(data: Dictionary) -> bool:
	if int(data.get("id",-1)) != request_id or data.get("version") != 1:
		return false
	if data.get("manifest") != world.get("navigation").get("version"):
		return false
	if not data.get("frames") is Array or not data.get("events") is Array:
		return false
	if data.frames.size() < 2 or data.frames.size() > 193 or data.events.size() > 16 or data.get("duration",0) < 500 or data.duration > 24000:
		return false
	var previous := -1
	for sample: Dictionary in data.frames:
		if not _lens(sample.get("camera")) or not sample.get("actors") is Array or sample.actors.size() > 3 or sample.at <= previous or sample.at > data.duration:
			return false
		previous = int(sample.at)
		for row in sample.actors:
			if not row is Array or row.size() not in [2,3] or not row[0] is String or not _lens(row[1]):
				return false
			if row.size() == 3 and (not row[2] is Array or row[2].size()!=2):
				return false
	return true

func _lens(pose: Variant) -> bool:
	if not pose is Array or pose.size() != 5:
		return false
	for part in pose:
		if not (part is float or part is int) or not is_finite(part) or absf(part)>1000.0:
			return false
	return true

func handle_event(packet: Dictionary) -> void:
	if packet.get("action") == "operators-clip" and reviewing and packet.get("round") == state.round:
		if packet.get("clip") is Dictionary and _valid_clip(packet.clip):
			clip = packet.clip
			finder.last_doors = -1
		else:
			notice = say("Клип или версия карты не совпадает","Clip or map version mismatch")
			notice_until = now_ms()+2200
	elif packet.get("intent") == "operators-nearest" and not packet.get("accepted",true):
		notice = say("Подойди к напарнику на 2,5 м","Move within 2.5 m of a teammate")
		notice_until = now_ms()+1800
	elif packet.get("action") == "emote" and packet.get("emote") in ["wave","clap"]:
		var others := world.get_node_or_null("RoomPeers")
		if others and others.get("actors").has(packet.get("from")):
			others.get("actors")[packet.from].node.gesture(packet.emote,1.35)

func _process(dt: float) -> void:
	if ended or ops.is_empty() or not hud.visible:
		return
	if reviewing:
		if ops.view is Dictionary and int(ops.view.clip) == int(clip.get("id",-1)):
			var local_now := int(ops.now) + Time.get_ticks_msec()-received_at
			var time := local_now - int(ops.view.at) + int(ops.view.get("offset",0))
			if time >= 0 and time < int(clip.duration)+140:
				finder.play(clip,mini(time,int(clip.duration)),dt)
		return
	var raised: bool = ops.device == "raised" or ops.recording != null
	if ops.holder == null or ops.device == "stowed":
		finder.phone.hide()
	elif ops.holder == me:
		finder.live(camera, raised, ops.recording != null, dt)
	else:
		for peer: Dictionary in players:
			if peer.id == ops.holder and peer.get("pose") is Array:
				finder.remote(peer.pose,ops.lensPitch,raised)
				return
		finder.phone.hide()
