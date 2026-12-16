extends CanvasLayer
## Free-only item wheel and local throwables; the paper plane keeps its separate flight path.
## Slots and physical dimensions/coefficients track the legacy school-items.js inventory.
signal equipped(id: String)
signal open_changed(value: bool)
signal contact(kind: StringName, at: Vector3)

const HudSkin := preload("res://scripts/ui/hud_style.gd")
const IDS := ["plane", "apple", "paper", "eraser", "pencil", "bottle", "tennis", "chalk"]
const RU := ["Бумажный самолётик", "Откусанное яблоко", "Скомканная бумага", "Ластик",
	"Карандаш", "Пустая бутылка", "Теннисный мяч", "Мел"]
const EN := ["Paper plane", "Bitten apple", "Paper ball", "Eraser",
	"Pencil", "Empty bottle", "Tennis ball", "Chalk"]
const TAB_RU := ["Самолёт","Яблоко","Бумага","Ластик","Карандаш","Бутылка","Мяч","Мел"]
const TAB_EN := ["Plane","Apple","Paper","Eraser","Pencil","Bottle","Ball","Chalk"]
const SIZES := [Vector3(.28,.045,.32), Vector3(.082,.076,.082), Vector3(.073,.071,.075),
	Vector3(.064,.025,.036), Vector3(.009,.177,.009), Vector3(.067,.211,.067),
	Vector3(.067,.067,.067), Vector3(.012,.063,.012)]
const MASSES := [.005,.125,.013,.026,.007,.024,.058,.011]
const DRAGS := [.38,.22,1.45,.28,.58,.92,.31,.43]
const BOUNCES := [.05,.24,.16,.19,.30,.37,.79,.29]
const SPEEDS := [7.8,8.6,5.8,7.4,7.1,6.8,10.1,6.7]
const COLORS := [Color("e6dfcd"),Color("a9362d"),Color("ded8c4"),Color("ca7779"),
	Color("db9e39"),Color("9bb7af"),Color("aaa54a"),Color("e4ddca")]
const MAX_ACTIVE := 16
const TIME_TO_LIVE := 30.0
const WORLD_MASK := 1 | 4
const IMPACT: Array[StringName] = [&"paper", &"thump", &"paper", &"tap", &"tap", &"tin", &"tap", &"tap"]

class ItemBody extends RigidBody3D:
	signal impact(at: Vector3)
	var lifetime := 0.0
	var _last_impact := -1.0
	var _incoming_speed_sq := 0.0

	func _impact(_other: Node) -> void:
		if lifetime - _last_impact < 0.14 or maxf(_incoming_speed_sq, linear_velocity.length_squared()) < 0.60:
			return
		_last_impact = lifetime
		impact.emit(global_position)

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

func _ready() -> void:
	layer = 12
	_view = WheelDisplay.new()
	_view.wheel = self
	_view.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_view)
	_view.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_view.resized.connect(_view.queue_redraw)
	_view.hide()
	get_window().focus_exited.connect(cancel)

func configure(world: Node3D, language: String) -> void:
	_world = world
	_language = language

func set_item(id: String, announce := false) -> void:
	if not id.is_empty() and not IDS.has(id): return
	selected = id
	if is_instance_valid(_view): _view.queue_redraw()
	if announce: equipped.emit(id)

func selection_hint() -> String:
	var i := IDS.find(selected)
	if i < 0: return ""
	var title: String = RU[i] if _language == "ru" else EN[i]
	var controls := "ЛКМ бросить · ПКМ положить" if _language == "ru" else "LMB throw · RMB drop"
	if selected == "plane":
		controls = "ЛКМ бросить · P убрать" if _language == "ru" else "LMB throw · P put away"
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
	wheel_open = true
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
	if index >= 0: set_item(IDS[index], true)

func _pick(index: int) -> void:
	if index == choice: return
	choice = index
	_view.queue_redraw()

static func sector(offset: Vector2, deadzone := 12.0) -> int:
	if offset.length_squared() < deadzone * deadzone: return -1
	return posmod(roundi(atan2(offset.x, -offset.y) / TAU * IDS.size()), IDS.size())

func _touch_sector(point: Vector2) -> int:
	var offset := point - _view.size * .5
	var factor := _fit(_view.size)
	return sector(offset, 64.0 * factor) if offset.length() <= 236.0 * factor else -1

## Boot calls before mouse look or gameplay hotkeys and marks true as consumed.
func handle_input(event: InputEvent) -> bool:
	if event is InputEventKey:
		var key: int = event.physical_keycode if event.physical_keycode != 0 else event.keycode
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
				KEY_LEFT, KEY_UP: _pick(0 if choice < 0 else posmod(choice - 1, IDS.size()))
				KEY_RIGHT, KEY_DOWN: _pick(0 if choice < 0 else posmod(choice + 1, IDS.size()))
				KEY_1, KEY_2, KEY_3, KEY_4, KEY_5, KEY_6, KEY_7, KEY_8: _pick(key - KEY_1)
		return true
	if not wheel_open: return false
	if event is InputEventMouseMotion and not _touch:
		_pointer = (_pointer + event.relative).limit_length(88.0)
		_pick(sector(_pointer))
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
	var font := ThemeDB.fallback_font
	var heavy := HudSkin.semibold()
	canvas.draw_rect(Rect2(Vector2.ZERO,canvas.size),Color("171a1673"))
	canvas.draw_circle(center,85.0*factor,HudSkin.PANEL,true,-1,true)
	canvas.draw_arc(center,85.0*factor,0.0,TAU,48,HudSkin.EDGE,maxf(1.0,1.4*factor),true)
	for i in IDS.size():
		var angle := i*TAU/IDS.size()
		var dir := Vector2(sin(angle),-cos(angle))
		var pos := center+dir*149.0*factor
		var hot := i == choice
		var active: bool = IDS[i] == selected
		var wedge := _sector_shape(center,angle,factor)
		canvas.draw_colored_polygon(wedge,HudSkin.PAPER if hot else HudSkin.PANEL)
		wedge.append(wedge[0])
		canvas.draw_polyline(wedge,HudSkin.FOCUS if hot or active else HudSkin.EDGE,maxf(1.0,1.5*factor),true)
		if active:
			canvas.draw_circle(center+dir*184.0*factor,3.0*factor,HudSkin.OXIDE if hot else HudSkin.FOCUS,true,-1,true)
		var title: String = TAB_RU[i] if _language == "ru" else TAB_EN[i]
		_text(canvas,heavy,pos+Vector2(0,-5)*factor,str(i+1),maxi(10,roundi(16*factor)),
			HudSkin.OXIDE if hot else HudSkin.PAPER)
		_text(canvas,font,pos+Vector2(0,19)*factor,title,
			_fit_text(font,title,106.0*factor,maxi(11,roundi(16*factor))),HudSkin.STOCK if hot else HudSkin.TEXT)
	var shown := choice if choice >= 0 else IDS.find(selected)
	var title := "Предметы" if _language == "ru" else "Items"
	if shown >= 0:
		title = RU[shown] if _language == "ru" else EN[shown]
	_text(canvas,heavy,center+Vector2(0,6)*factor,title,
		_fit_text(heavy,title,149.0*factor,maxi(12,roundi(21*factor))),HudSkin.PAPER)
	var help := "Мышь или стрелки · Отпусти Q для выбора · Esc отменить" if _language == "ru" \
		else "Mouse or arrow keys · Release Q to equip · Esc cancels"
	if _touch: help = "Коснись предмета" if _language == "ru" else "Tap an item"
	_text(canvas,font,center+Vector2(0,221)*factor,help,
		_fit_text(font,help,canvas.size.x-30.0,maxi(11,roundi(15*factor))),HudSkin.TEXT)

func _sector_shape(center: Vector2, angle: float, factor: float) -> PackedVector2Array:
	# Same eight angles as the existing input selection; no invisible
	# mismatch between the highlighted tab and the selected item.
	var width := TAU/IDS.size()*0.5-0.023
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
	var index := IDS.find(selected)
	if index < 1 or not is_instance_valid(_world) or not _world.is_inside_tree() 			or not origin.is_finite() or not heading.is_finite() or heading.length_squared() < 0.01: return false
	var forward := heading.normalized()
	var spawn := origin + forward * .38 - Vector3.UP * .14
	var state := _world.get_world_3d().direct_space_state
	var launch_ray := PhysicsRayQueryParameters3D.create(origin, spawn, WORLD_MASK)
	launch_ray.hit_from_inside = true
	if not state.intersect_ray(launch_ray).is_empty(): return false
	var size: Vector3 = SIZES[index]
	var clearance := SphereShape3D.new()
	clearance.radius = size.length() * 0.5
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
	item.max_contacts_reported = 2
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
	if index in [1,2,6]:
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
	_bodies.append(item)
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
