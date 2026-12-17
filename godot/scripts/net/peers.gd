extends Node3D
const STUDENT := preload("res://scenes/actors/Student.tscn")
const MONITOR := preload("res://scenes/actors/HallMonitor.tscn")
var actors: Dictionary = {}
const NEAR_DISTANCE_SQ := 15.0*15.0
const DISTANT_ANIMATION_PERIOD := 1.0/16.0

func sync(packet: Dictionary, me: String) -> void:
	var visible_ids: Dictionary = {}
	for entry in packet.players:
		if entry.id==me or entry.get("pose")==null: continue
		visible_ids[entry.id] = true
		var is_monitor: bool = entry.get("role")=="monitor"
		var position_data: Array = entry.pose
		var pos := Vector3(position_data[0],position_data[1],position_data[2])
		if actors.has(entry.id) and actors[entry.id].node.monitor!=is_monitor:
			_remove(entry.id)
		if not actors.has(entry.id):
			var actor: Node3D = (MONITOR if is_monitor else STUDENT).instantiate()
			add_child(actor)
			actor.position = pos
			actor.rotation.y = position_data[3]
			var screen := VisibleOnScreenNotifier3D.new()
			screen.aabb = AABB(Vector3(-0.85,-0.1,-0.85),Vector3(1.7,2.1,1.7))
			actor.add_child(screen)
			if actor.clips != null:
				actor.clips.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
			actors[entry.id] = {"node":actor,"point":pos,"yaw":position_data[3],"speed":0.0,
				"screen":screen,"frames":0,"clock":0.0,"down":false}
		var record: Dictionary = actors[entry.id]
		var distance: float = record.point.distance_to(pos)
		record.speed = minf(distance*20.0,6.6)
		if distance>3.0: record.node.position = pos
		record.point = pos
		record.yaw = position_data[3]
		var flags := int(entry.get("body",0))
		record.node.crouched = bool(flags&1)
		record.node.airborne = bool(flags&2)
		record.node.carrying = bool(flags&8)
		var down := bool(flags&4)
		if down:
			record.speed = 0.0
			record.node.gesture("fall",0.15)
		elif record.down:
			record.node.gesture("getup",0.55)
		record.down = down
	for id in actors.keys():
		if not visible_ids.has(id): _remove(id)

func _remove(id: String) -> void:
	var actor: Node3D = actors[id].node
	actor.hide()
	actor.queue_free()
	actors.erase(id)

func _process(delta: float) -> void:
	var alpha := 1.0-exp(-delta*18.0)
	var eyes := get_viewport().get_camera_3d()
	var headless := DisplayServer.get_name() == "headless"
	for id in actors:
		var r: Dictionary = actors[id]
		var actor: Node3D = r.node
		actor.position = actor.position.lerp(r.point,alpha)
		actor.rotation.y = lerp_angle(actor.rotation.y,r.yaw,alpha)
		r.frames += 1
		var near := headless or eyes == null or actor.global_position.distance_squared_to(eyes.global_position)<NEAR_DISTANCE_SQ
		# Keep authoritative interpolation at display cadence, independently of
		# the skin transform budget. Distant hidden peers don't burn mixer work.
		if not near and r.frames > 3 and not r.screen.is_on_screen():
			r.clock = 0.0
			continue
		r.clock += delta
		if near or r.clock >= DISTANT_ANIMATION_PERIOD:
			var ticks := minf(r.clock,0.15)
			r.clock = 0.0
			actor.animate(r.speed,ticks)
			if actor.clips != null:
				actor.clips.advance(ticks)
