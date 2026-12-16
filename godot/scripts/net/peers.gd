extends Node3D
const STUDENT := preload("res://scenes/actors/Student.tscn")
const MONITOR := preload("res://scenes/actors/HallMonitor.tscn")
var actors: Dictionary = {}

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
			actors[entry.id] = {"node":actor,"point":pos,"yaw":position_data[3],"speed":0.0}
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
		if flags&4: record.node.gesture("fall",0.15)
	for id in actors.keys():
		if not visible_ids.has(id): _remove(id)

func _remove(id: String) -> void:
	var actor: Node3D = actors[id].node
	actor.hide()
	actor.queue_free()
	actors.erase(id)

func _process(delta: float) -> void:
	var alpha := 1.0-exp(-delta*18.0)
	for r in actors.values():
		var actor: Node3D = r.node
		actor.position = actor.position.lerp(r.point,alpha)
		actor.rotation.y = lerp_angle(actor.rotation.y,r.yaw,alpha)
		actor.animate(r.speed,delta)
