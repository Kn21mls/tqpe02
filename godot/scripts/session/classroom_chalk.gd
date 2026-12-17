extends Node3D
## School-model-pinned drawing surface. Wiping/drawing add no colliders and
## never touch projector screens, room state, or the baked scene.
const MODEL := "dd9b24c8d628e0aac8775b1f3d6ed13881e957d46869c39babedc2abccd8f5da"
const BOARD_ID := "f3_whiteboard"
const CENTER := Vector3(19.23046875,9.10009765625,38.5)
const FRONT := Vector3(.7088767523,0.0,.7053323685)
const RIGHT := Vector3(.7053323685,0.0,-.7088767523)
const HALF := Vector2(.49,.49)
const REACH := 2.2
const MASK := 1 | 4
const MAX_STROKES := 96
const MAX_POINTS := 72
const STORE_PATH := "user://nis-classroom-chalk-v1.cfg"

var drawing := false
var _strokes: Array[PackedVector2Array] = []
var _stroke := PackedVector2Array()
var _completed := ImmediateMesh.new()
var _active := ImmediateMesh.new()
var _ink := StandardMaterial3D.new()
var _path := STORE_PATH

func _ready() -> void:
	_ink.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_ink.albedo_color = Color("#39393b")
	_ink.cull_mode = BaseMaterial3D.CULL_DISABLED
	_layer(_completed)
	_layer(_active)
	_restore()
	_redraw(_completed, _strokes)

func configure_storage(path: String) -> void:
	_path = path

func _layer(geometry: ImmediateMesh) -> void:
	var view := MeshInstance3D.new()
	view.mesh = geometry
	view.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	view.custom_aabb = AABB(CENTER - Vector3.ONE, Vector3.ONE * 2.0)
	add_child(view)

static func _inside(pos: Vector2) -> bool:
	return pos.is_finite() and absf(pos.x) <= HALF.x and absf(pos.y) <= HALF.y

func target(origin: Vector3, heading: Vector3) -> Vector2:
	if not origin.is_finite() or not heading.is_finite() or heading.length_squared() < .5:
		return Vector2.INF
	var aim := heading.normalized()
	var approach := aim.dot(FRONT)
	if approach > -.10: return Vector2.INF
	var distance := (CENTER - origin).dot(FRONT) / approach
	if distance < .14 or distance > REACH: return Vector2.INF
	var point := origin + aim * distance
	var relative := point - CENTER
	var at := Vector2(relative.dot(RIGHT), relative.y)
	if not _inside(at): return Vector2.INF
	# A board projection is never enough; the same visible, physical surface
	# must be the first registered hit (not the frame, a door, or a nearby desk).
	var ray := PhysicsRayQueryParameters3D.create(origin, point + aim * .035, MASK)
	ray.hit_from_inside = true
	var hit := get_world_3d().direct_space_state.intersect_ray(ray)
	if hit.is_empty() or not hit.collider is StaticBody3D: return Vector2.INF
	if (hit.position as Vector3).distance_to(point) > .024 or absf((hit.normal as Vector3).dot(FRONT)) < .94:
		return Vector2.INF
	return at

func begin(at: Vector2) -> void:
	if drawing or not _inside(at): return
	drawing = true
	_stroke = PackedVector2Array([at])
	_redraw(_active, [_stroke])

func update_stroke(at: Vector2) -> void:
	if not drawing: return
	if not _inside(at):
		finish()
		return
	var gap := at.distance_squared_to(_stroke[-1])
	if gap > .095 ** 2:
		# Do not draw connections across an obstruction or a sudden camera jump.
		finish()
		return
	if gap < .008 ** 2: return
	_stroke.append(at)
	if _stroke.size() >= MAX_POINTS:
		finish()
	else:
		_redraw(_active, [_stroke])

func finish() -> void:
	if not drawing: return
	drawing = false
	if not _stroke.is_empty():
		if _strokes.size() >= MAX_STROKES: _strokes.pop_front()
		_strokes.append(_stroke)
		_stroke = PackedVector2Array()
		_active.clear_surfaces()
		_redraw(_completed, _strokes)
		_save()

func erase(at: Vector2) -> bool:
	if not _inside(at) or drawing: return false
	var best := .058 ** 2
	var pick := -1
	for i in range(_strokes.size()-1, -1, -1):
		for j in _strokes[i].size():
			var a := _strokes[i][j]
			var b := _strokes[i][mini(j+1,_strokes[i].size()-1)]
			var foot := Geometry2D.get_closest_point_to_segment(at,a,b) if a != b else a
			var d := foot.distance_squared_to(at)
			if d > best: continue
			pick = i
			best = d
	if pick < 0: return false
	_strokes.remove_at(pick)
	_redraw(_completed, _strokes)
	_save()
	return true

func stroke_count() -> int:
	return _strokes.size()

func _vertex(point: Vector2) -> Vector3:
	return CENTER + RIGHT * point.x + Vector3.UP * point.y + FRONT * .005

func _redraw(target_mesh: ImmediateMesh, strokes: Array) -> void:
	target_mesh.clear_surfaces()
	if strokes.is_empty(): return
	target_mesh.surface_begin(Mesh.PRIMITIVE_TRIANGLES,_ink)
	for points: PackedVector2Array in strokes:
		for i in maxi(1,points.size()-1):
			var a := points[i]
			var b := points[mini(i+1,points.size()-1)]
			if a == b:
				a.x -= .0025
				b.x += .0025
			var half := (b-a).orthogonal().normalized() * .0024
			for point: Vector2 in [a-half,b-half,b+half,a-half,b+half,a+half]:
				target_mesh.surface_add_vertex(_vertex(point.clamp(-HALF,HALF)))
	target_mesh.surface_end()

func _restore() -> void:
	if _path.is_empty() or not FileAccess.file_exists(_path): return
	var file := FileAccess.open(_path, FileAccess.READ)
	if file == null or file.get_length() > 350000: return
	file.close()
	var store := ConfigFile.new()
	if store.load(_path) != OK or store.get_value("board","model","") != MODEL or store.get_value("board","surface","") != BOARD_ID: return
	var rows: Variant = store.get_value("board","strokes",[])
	if not rows is Array or rows.size() > MAX_STROKES: return
	for line: Variant in rows:
		if not line is PackedVector2Array or line.is_empty() or line.size() > MAX_POINTS: continue
		var valid := true
		for point: Vector2 in line:
			if not _inside(point):
				valid = false
				break
		if valid: _strokes.append(line)

func _save() -> void:
	if _path.is_empty(): return
	var store := ConfigFile.new()
	store.set_value("board","model",MODEL)
	store.set_value("board","surface",BOARD_ID)
	store.set_value("board","strokes",_strokes)
	store.save(_path)
