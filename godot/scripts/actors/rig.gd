extends Node3D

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
var head := -1

func _ready() -> void:
	head = bones.find_bone("head")
	if monitor:
		return
	clips = find_children("*", "AnimationPlayer", true, false)[0]
	for key in ["idle", "walk", "run", "carry", "crouch_idle", "crouch_walk", "sit"]:
		if clips.has_animation(key):
			clips.get_animation(key).loop_mode = Animation.LOOP_LINEAR
	clips.play("idle")
	if local_body:
		# Imported head tracks can restore a scale after the initial pose.
		clips.mixer_applied.connect(_hide_head)
		_hide_head()

func _hide_head() -> void:
	bones.set_bone_pose_scale(head, Vector3.ONE * 0.001)

func gesture(clip: String, seconds: float) -> void:
	override_time = seconds
	override_clip = clip

func animate(speed: float, delta: float) -> void:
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
	if clips.current_animation != next:
		clips.play(next, 0.14)
	var base := float({"walk":2.8,"run":6.66,"crouch_walk":0.9}.get(next,0.0))
	clips.speed_scale = clampf(speed/base,0.2,1.9) if base > 0 else 1.0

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
