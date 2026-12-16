extends Node3D
## One instance per game session. Only one mode processes inputs or snapshots.
signal hint(text: String)
signal finished(text: String)
signal command(data: Dictionary)
signal lock_controls(locked: bool)

const Mode := preload("res://scripts/modes/mode.gd")
const MODES := {
	"hunt": preload("res://scripts/modes/hunt.gd"),
	"seek": preload("res://scripts/modes/seek.gd"),
	"chaos": preload("res://scripts/modes/chaos.gd"),
	"operators": preload("res://scripts/modes/operators.gd"),
}
var active: Mode

func setup(mode: String, world: Node3D, player: CharacterBody3D, camera: Camera3D, lang: String, online: bool) -> void:
	if active:
		remove_child(active)
		active.queue_free()
		active = null
	if not MODES.has(mode):
		return
	active = MODES[mode].new()
	add_child(active)
	active.hint.connect(hint.emit)
	active.command.connect(command.emit)
	active.finished.connect(finished.emit)
	active.lock_controls.connect(lock_controls.emit)
	active.setup(world, player, camera, lang, online)

func stream_focus(fallback: Vector3) -> Vector3:
	return active.stream_focus(fallback) if active else fallback

func use() -> bool:
	return active != null and not active.ended and active.use()

func apply_snapshot(snapshot: Dictionary, my_id: String) -> void:
	if active:
		active.apply_snapshot(snapshot, my_id)

func handle_event(message: Dictionary) -> void:
	if active and not active.ended:
		active.handle_event(message)

func noise(point: Vector3, radius: float) -> void:
	if active and not active.ended:
		active.noise(point, radius)
