extends RefCounted
## Keeps simulation and controls at their normal rates; only the 3D buffer changes.
## A warm-up and a wide recovery band keep map loads and isolated spikes out of tuning.
const WINDOW := 1.0
const MIN_FRAMES := 5
const SLOW_FPS := 43
const FAST_FPS := 58
const STEPS := [0.50,0.58,0.66,0.76,0.87,1.0]
var enabled := false
var ceiling := 5
var tier := 5
var _frame_count := 0
var _span := 0.0
var _cooldown := 0.0
var _slow := 0
var _fast := 0
var _major_stalls := 0
var _active := false

func configure(use_budget: bool, preset: int, web: bool) -> void:
	enabled = use_budget
	ceiling = 2 if preset == 0 else 5
	tier = mini(ceiling,4 if preset==2 else 3) if enabled and web else ceiling
	_active = false
	_reset(2.0)

func _reset(hold: float) -> void:
	_cooldown = hold
	_frame_count = 0
	_span = 0.0
	_slow = 0
	_fast = 0
	_major_stalls = 0

func scale() -> float:
	return STEPS[tier]

func sample(seconds: float, playing: bool) -> bool:
	if not enabled:
		return false
	if not playing:
		_active = false
		return false
	if not _active:
		_active = true
		_reset(2.0)
	# A tab restore or suspended process can report seconds of fake frame cost.
	if not is_finite(seconds) or seconds <= 0.0 or seconds > 3.0:
		_reset(2.0)
		return false
	if _cooldown > 0.0:
		_cooldown -= seconds
		return false
	_major_stalls = _major_stalls+1 if seconds >= 0.18 else 0
	if _major_stalls >= 3 and tier > 0:
		tier = maxi(0,tier-2)
		_reset(2.5)
		return true
	_span += seconds
	_frame_count += 1
	if _span < WINDOW or _frame_count < MIN_FRAMES:
		return false
	var fps := _frame_count / _span
	_span = 0.0
	_frame_count = 0
	_slow = _slow+1 if fps < SLOW_FPS else 0
	_fast = _fast+1 if fps >= FAST_FPS else 0
	if _slow >= 2 and tier > 0:
		tier -= 1
		_reset(2.0)
		return true
	if _fast >= 8 and tier < ceiling:
		tier += 1
		_reset(3.0)
		return true
	return false
