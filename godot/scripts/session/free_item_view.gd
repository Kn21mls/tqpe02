extends Node3D
## The local Free Play player's equipped prop, drawn in the real school scene.
## No colliders, extra camera, render pass, or modifications to the aim transform.
var _eyes: Camera3D
var _model: Node3D
var _chosen := ""
var _blocked := true
var _reduced := false
var _release := 0.0
var _catch := 0.0
var _size := Vector2.ZERO
var _fov := 0.0
var _near := 0.0
var _fit := 1.0
var _home := Vector3.ZERO
var _aspect_mode := Camera3D.KEEP_HEIGHT
const RETURN_TIME := .24
const RELEASE_TIME := .09
const CATCH_TIME := .14

func _init() -> void:
	hide()

func setup(eyes: Camera3D) -> void:
	_eyes = eyes
	name = "FreeItemView"
	eyes.add_child(self)

func hold(id: String, make: Callable) -> void:
	if id == _chosen: return
	_chosen = id
	_release = 0.0
	_catch = 0.0
	if is_instance_valid(_model):
		_model.hide()
		remove_child(_model)
		_model.queue_free()
		_model = null
	if not id.is_empty() and make.is_valid():
		_model = Node3D.new()
		make.call(_model)
		for mesh in _model.find_children("*","MeshInstance3D",true,false):
			(mesh as MeshInstance3D).cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(_model)
	tick(0.0)

func choose_state(available: bool, reduce_motion: bool) -> void:
	var blocked := not available
	if blocked == _blocked and reduce_motion == _reduced: return
	if blocked:
		_release = 0.0
		_catch = 0.0
	_blocked = blocked
	_reduced = reduce_motion
	tick(0.0)

func gesture(action: StringName) -> void:
	if _blocked or not is_instance_valid(_model): return
	if action == &"release" or action == &"drop":
		# Never show a second copy for the first frames of the physical shot.
		_release = RETURN_TIME
		_catch = 0.0
	elif not _reduced:
		_catch = CATCH_TIME
	tick(0.0)

func tick(delta: float) -> void:
	var dt := clampf(delta, 0.0, .05)
	_release = maxf(0.0, _release-dt)
	_catch = maxf(0.0, _catch-dt)
	visible = not _blocked and is_instance_valid(_model) and is_instance_valid(_eyes) \
		and _release <= RETURN_TIME-RELEASE_TIME
	if not visible: return
	var area := _eyes.get_viewport().get_visible_rect().size
	if area != _size or _eyes.fov != _fov or _eyes.near != _near or _eyes.keep_aspect != _aspect_mode:
		_size = area
		_fov = _eyes.fov
		_near = _eyes.near
		_aspect_mode = _eyes.keep_aspect
		var aspect := _size.x / maxf(1.0,_size.y)
		_home = _eyes.to_local(_eyes.project_position(_size * Vector2(.78 if aspect >= 1.0 else .73,.82),maxf(.52,_near+.28)))
		_fit = clampf(aspect, .57, 1.0)
	var t := clampf(_release/(RETURN_TIME-RELEASE_TIME),0.0,1.0)
	var recoil := t*t*(3.0-2.0*t) if not _reduced else 0.0
	var pull := sin(PI * _catch / CATCH_TIME) if not _reduced else 0.0
	var scale_hint := 1.0
	match _chosen:
		"chalk","pencil": scale_hint = 1.36
		"basketball","plane": scale_hint = .73
	position = _home + Vector3(.024*recoil,-.075*recoil-.025*pull,.022*recoil)
	rotation = Vector3(-.16 + .38*recoil + .12*pull,-.21,.31 - .14*recoil)
	scale = Vector3.ONE * scale_hint * _fit
