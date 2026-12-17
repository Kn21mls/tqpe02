extends Node3D

# Only the player's eyes draw this copy. Peers, hall monitor and playback
# retain their original full model and untouched authored clips.
const VIEW_BODY_LAYER := 1 << 16
const VIEW_SURFACES := [&"jacket", &"shirt", &"tie", &"trousers", &"shoes", &"skin", &"badge"]
const LOOP_CLIPS := [&"idle", &"walk", &"run", &"carry", &"crouch_idle", &"crouch_walk", &"sit"]
const GroundedCrouch := preload("res://scripts/actors/grounded_crouch.gd")
static var _view_meshes: Dictionary[ArrayMesh, ArrayMesh] = {}
static var _peer_libraries: Dictionary[AnimationLibrary, AnimationLibrary] = {}
static var _view_libraries: Dictionary[AnimationLibrary, AnimationLibrary] = {}

@export var monitor := false
@export var local_body := false
@onready var bones: Skeleton3D = find_children("*", "Skeleton3D", true, false)[0]
var clips: AnimationPlayer
var phase := 0.0
var breath := 0.0
var effort := 0.0
var crouched := false
var airborne := false
var carrying := false
var override_clip := ""
var override_time := 0.0
var _new_gesture := false

func _ready() -> void:
	if monitor:
		return
	clips = find_children("*", "AnimationPlayer", true, false)[0]
	# Configure loop behavior on playback copies, not the imported glTF
	# resources. Local crouch uses the old grounded version of the same clip.
	var cache := _view_libraries if local_body else _peer_libraries
	for library_name in clips.get_animation_library_list():
		var original := clips.get_animation_library(library_name)
		if not cache.has(original):
			cache[original] = _playback_library(original)
		clips.remove_animation_library(library_name)
		clips.add_animation_library(library_name,cache[original])
	clips.play("idle")
	if local_body:
		_install_view_body()


func _playback_library(original: AnimationLibrary) -> AnimationLibrary:
	var playback := AnimationLibrary.new()
	for clip_name in original.get_animation_list():
		var source := original.get_animation(clip_name)
		var clip := source
		if local_body and clip_name in [&"crouch_idle",&"crouch_walk"]:
			var grounded := GroundedCrouch.bake(source,bones,clip_name == &"crouch_walk")
			if grounded:
				clip = grounded
				clip.set_meta("grounded_view",true)
		if clip_name in LOOP_CLIPS and clip.loop_mode != Animation.LOOP_LINEAR:
			if clip == source: clip = source.duplicate() as Animation
			clip.loop_mode = Animation.LOOP_LINEAR
		playback.add_animation(clip_name,clip)
	return playback


func _install_view_body() -> void:
	# In Student v3 the complete face/neck, hair and facial details have
	# independent surfaces. Omit only these three for self-view, exactly
	# as the legacy client did. Keep the original jacket, badge, tie,
	# hands, trousers and shoes without warping or punching holes.
	for node in find_children("*", "MeshInstance3D", true, false):
		var part := node as MeshInstance3D
		var source := part.mesh as ArrayMesh
		if not source:
			part.hide()
			continue
		if not _view_meshes.has(source):
			var view := ArrayMesh.new()
			for i in source.get_surface_count():
				var surface_name := StringName(source.surface_get_name(i))
				if not surface_name in VIEW_SURFACES: continue
				view.add_surface_from_arrays(source.surface_get_primitive_type(i),source.surface_get_arrays(i),
					[],{},source.surface_get_format(i) & Mesh.ARRAY_FLAG_USE_8_BONE_WEIGHTS)
				var index := view.get_surface_count()-1
				view.surface_set_name(index,surface_name)
				view.surface_set_material(index,source.surface_get_material(i))
			_view_meshes[source] = view
		var local := _view_meshes[source]
		if local.get_surface_count() == 0:
			part.hide()
			continue
		part.mesh = local
		part.layers = VIEW_BODY_LAYER
		part.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF


func gesture(clip: String, seconds: float) -> void:
	# Repeated snapshots can extend one gesture while it plays; they are
	# not a new event and must not return it to its starting pose.
	_new_gesture = _new_gesture or override_clip != clip or override_time <= 0.0
	override_time = seconds
	override_clip = clip

func animate(speed: float, delta: float, backwards := false) -> void:
	if monitor:
		_monitor_stride(speed, delta)
		return
	override_time -= delta
	var next := "idle"
	if override_time > 0.0:
		next = override_clip
	elif airborne:
		next = "jump"
	elif crouched:
		next = "crouch_walk" if speed > 0.12 else "crouch_idle"
	elif speed > 3.1:
		next = "run"
	elif speed > 0.12:
		next = "walk"
	elif carrying:
		next = "carry"
	if not clips.has_animation(next):
		next = "walk" if speed > 0.1 else "idle"
	# assigned_animation retains the last pose after a one-shot; don't
	# restart jump during long falls or land while its gesture winds down.
	var restart := _new_gesture and next == override_clip and clips.assigned_animation == next
	if restart:
		clips.stop(true)
	if restart or clips.assigned_animation != next:
		clips.play(next,0.14)
	_new_gesture = false
	var base := 2.8 if next == "walk" else (6.66 if next == "run" else (0.9 if next == "crouch_walk" else 0.0))
	var playing := clips.get_animation(next)
	if next == "crouch_walk" and playing.has_meta("grounded_view"):
		clips.speed_scale = GroundedCrouch.rate(playing.length,speed)
	else:
		clips.speed_scale = clampf(speed/base,0.2,1.9) if base > 0 else 1.0
	if local_body and backwards and next in ["walk","crouch_walk"]:
		clips.speed_scale *= -1.0

func _bend(joint: String, x: float, y := 0.0, z := 0.0) -> void:
	var i := bones.find_bone(joint)
	bones.set_bone_pose_rotation(i, bones.get_bone_rest(i).basis.get_rotation_quaternion() * Quaternion.from_euler(Vector3(x,y,z)))

func _monitor_stride(speed: float, dt: float) -> void:
	var running := speed > 3.1
	phase = fmod(phase + speed * dt * (8.0 if running else 6.5), TAU)
	breath += dt * (2.6 if running else 1.37)
	effort = lerpf(effort, (0.31 if running else 0.16) if speed > 0.08 else 0.0, 1.0-exp(-dt*10.0))
	var swing := sin(phase)*effort
	var trail := sin(phase-0.64)*effort
	var inhale := sin(breath)*0.015
	$Model.position.y = (absf(cos(phase))-0.5)*effort*0.068
	_bend("head", -0.075-absf(swing)*0.16-inhale*0.33,0.0,trail*0.08)
	_bend("neck",-0.035+inhale*0.46)
	_bend("chest",0.013-effort*0.28+inhale,-swing*0.31)
	for side in ["L","R"]:
		var s := 1.0 if side=="L" else -1.0
		_bend("upper_arm."+side,s*swing)
		_bend("forearm."+side,-s*trail*0.43-0.038)
		_bend("hand."+side,s*sin(phase-1.1)*effort*0.26)
		_bend("thigh."+side,-s*swing*0.86)
		_bend("shin."+side,maxf(0.0,s*swing)*0.61)
