extends RefCounted
## Scoring accepts only measured rigid-body flight, contact and retrieval facts.
## Records are local to this client; they never enter room state.
const PATH := "user://nis-free-activities-v1.cfg"
const MAX_STREAK := 999
const BOTTLE_TIMEOUT := 6.0
const TENNIS_TIMEOUT := 8.0
const BOTTLE_DRILL_GOAL := 3
const BOTTLE_DRILL_ATTEMPTS := 5
const VOLLEY_GOAL := 3

var bottle_phase := "idle"
var bottle_streak := 0
var bottle_best := 0
var tennis_phase := "idle"
var tennis_streak := 0
var tennis_best := 0
var clean_streak := 0
var clean_best := 0
var drill_kind := ""
var drill_phase := "idle"
var drill_score := 0
var drill_attempts := 0
var volley_best_ms := 0
var volley_elapsed_ms := 0
var _volley_elapsed := 0.0
var _volley_timing := false

var _path: String
var _bottle_age := 0.0
var _bottle_settled := 0.0
var _inverted := false
var _tennis_age := 0.0
var _bounces := 0
var _floor_touched := false
var _reach := 0.0

func _init(path := PATH) -> void:
	_path = path
	var config := ConfigFile.new()
	if not path.is_empty() and config.load(path) == OK:
		bottle_best = _best(config, "bottle")
		tennis_best = _best(config, "tennis")
		clean_best = _best(config, "clean")
		volley_best_ms = _best_time(config)

static func _best(config: ConfigFile, key: String) -> int:
	var value: Variant = config.get_value("records", key, 0)
	return int(value) if value is int and value >= 0 and value <= MAX_STREAK else 0

static func _best_time(config: ConfigFile) -> int:
	var value: Variant = config.get_value("records", "volley_ms", 0)
	return int(value) if value is int and value >= 1 and value <= 300000 else 0

func _save() -> void:
	if _path.is_empty(): return
	var config := ConfigFile.new()
	# A stale in-memory record must not overwrite a better stored result.
	config.load(_path)
	for pair: Array in [["bottle",bottle_best], ["tennis",tennis_best], ["clean",clean_best]]:
		config.set_value("records", pair[0], maxi(pair[1], _best(config, pair[0])))
	var saved_time := _best_time(config)
	if volley_best_ms > 0:
		config.set_value("records", "volley_ms", mini(saved_time,volley_best_ms) if saved_time > 0 else volley_best_ms)
	config.save(_path)

func start_drill(kind: String) -> bool:
	if kind not in ["bottle","tennis"] or bottle_phase == "flight" or tennis_tracking(): return false
	drill_kind = kind
	drill_phase = "running"
	drill_score = 0
	drill_attempts = 0
	_restart_volley()
	return true

func cancel_drill() -> void:
	drill_kind = ""
	drill_phase = "idle"
	drill_score = 0
	drill_attempts = 0
	_restart_volley()

func _restart_volley() -> void:
	_volley_timing = false
	_volley_elapsed = 0.0
	volley_elapsed_ms = 0
	if drill_kind == "tennis" and drill_phase == "running": drill_score = 0

func tick_drill(dt: float) -> void:
	if drill_phase == "running" and drill_kind == "tennis" and _volley_timing:
		_volley_elapsed += dt

func _note_flip(landed: bool) -> void:
	if drill_kind != "bottle" or drill_phase != "running": return
	drill_attempts += 1
	if landed: drill_score += 1
	if drill_score >= BOTTLE_DRILL_GOAL: drill_phase = "completed"
	elif drill_attempts >= BOTTLE_DRILL_ATTEMPTS: drill_phase = "failed"

func _note_volley(clean: bool) -> void:
	if drill_kind != "tennis" or drill_phase != "running" or not _volley_timing: return
	if not clean:
		_restart_volley()
		return
	drill_score += 1
	if drill_score < VOLLEY_GOAL: return
	drill_phase = "completed"
	volley_elapsed_ms = roundi(_volley_elapsed * 1000)
	_volley_timing = false
	if volley_elapsed_ms > 0 and volley_elapsed_ms <= 300000 and (volley_best_ms == 0 or volley_elapsed_ms < volley_best_ms):
		volley_best_ms = volley_elapsed_ms
		_save()

static func bottle_launch(forward: Vector3) -> Array[Vector3]:
	var flat := Vector3(forward.x, 0.0, forward.z).normalized()
	if flat.length_squared() < .01: flat = Vector3.FORWARD
	var aim := clampf(forward.y, -.55, .55)
	# Loft changes physical airtime relative to one rotation. No orientation
	# correction or fake landing; terrain, contact and damping decide the flip.
	var velocity := flat * (1.3 + .60 * aim) + Vector3.UP * (1.78 + 3.0 * aim)
	var angular := flat.cross(Vector3.UP) * 8.42
	return [velocity, angular]

func start_bottle() -> void:
	if bottle_phase == "flight": finish_bottle(false)
	bottle_phase = "flight"
	_bottle_age = 0.0
	_bottle_settled = 0.0
	_inverted = false

func finish_bottle(upright: bool) -> void:
	if bottle_phase != "flight": return
	bottle_phase = "landed" if upright else "missed"
	bottle_streak = mini(MAX_STREAK, bottle_streak + 1) if upright else 0
	_note_flip(upright)
	if bottle_streak > bottle_best:
		bottle_best = bottle_streak
		_save()

func sample_bottle(dt: float, up: float, supported: bool, speed: float, spin: float) -> bool:
	if bottle_phase != "flight": return false
	_bottle_age += dt
	_inverted = _inverted or up <= -.35
	var still := supported and speed <= .11 and spin <= .22
	_bottle_settled = _bottle_settled + dt if still else 0.0
	if _bottle_settled >= .3:
		finish_bottle(_inverted and up >= .956)
	elif _bottle_age >= BOTTLE_TIMEOUT:
		finish_bottle(false)
	return bottle_phase != "flight"

static func tennis_surface(normal: Vector3, before: Vector3, after: Vector3) -> String:
	if normal.length_squared() < .9: return ""
	if absf(normal.y) >= .72:
		return "floor" if before.y < -.6 and after.y > before.y + .5 else ""
	if absf(normal.y) > .30: return ""
	var enter := before.dot(normal)
	var exit := after.dot(normal)
	return "wall" if absf(enter) > 1.0 and enter * exit < -.25 else ""

func tennis_tracking() -> bool:
	return tennis_phase == "flight" or tennis_phase == "returned"

func start_tennis() -> void:
	if drill_kind == "tennis" and drill_phase == "running": _volley_timing = true
	tennis_phase = "flight"
	_tennis_age = 0.0
	_floor_touched = false
	_bounces = 0
	_reach = 0.0

func tennis_reach() -> void:
	if tennis_tracking(): _reach = .48

func cancel_reach() -> void:
	_reach = 0.0

func tennis_can_catch() -> bool:
	return tennis_phase == "returned" and _reach > 0.0

func tick_tennis(dt: float) -> bool:
	if not tennis_tracking(): return false
	_reach = maxf(0.0, _reach - dt)
	_tennis_age += dt
	if _tennis_age < TENNIS_TIMEOUT: return false
	reset_tennis("missed")
	return true

func tennis_contact(kind: String) -> bool:
	if not tennis_tracking(): return false
	if kind == "support": _floor_touched = true
	elif kind == "floor":
		_floor_touched = true
		_bounces += 1
		if tennis_phase == "flight" or _bounces > 1:
			reset_tennis("missed")
			return true
	elif kind == "wall" and tennis_phase == "flight":
		tennis_phase = "returned"
		tennis_streak = mini(MAX_STREAK, tennis_streak + 1)
		if tennis_streak > tennis_best:
			tennis_best = tennis_streak
			_save()
		return true
	return false

func catch_tennis() -> bool:
	if not tennis_can_catch(): return false
	var clean := not _floor_touched
	tennis_phase = "ready"
	_reach = 0.0
	clean_streak = mini(MAX_STREAK, clean_streak + 1) if clean else 0
	_note_volley(clean)
	if clean_streak > clean_best:
		clean_best = clean_streak
		_save()
	return clean

func reset_tennis(next := "idle") -> void:
	if drill_kind == "tennis" and drill_phase == "running": _restart_volley()
	tennis_phase = next
	tennis_streak = 0
	clean_streak = 0
	_reach = 0.0
