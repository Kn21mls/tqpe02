extends RefCounted
## Device-only profile. No part of it is included in room admission or score.
## Only accepted Free Play outcomes reach the unlock methods.
const PATH := "user://nis-local-progress-v1.cfg"
const XP_STEP := 30
const BADGES := {
	"first-glide": [10,"Первый полёт","First glide"],
	"first-basket": [10,"Первое попадание","First basket"],
	"first-flip": [10,"Первый переворот","First bottle flip"],
	"wall-rally": [15,"Серия у стены","Wall rally"],
	"clean-wall-rally": [15,"Ловля с лёта","Clean catches"],
}
var _path: String
var _earned: Dictionary = {}
var best_plane := 0.0

func _init(path := PATH) -> void:
	_path = path
	_merge_disk()

func _merge_disk() -> void:
	if _path.is_empty(): return
	var config := ConfigFile.new()
	if config.load(_path) != OK: return
	for id: String in BADGES:
		var marker: Variant = config.get_value("earned",id,false)
		if marker is bool and marker: _earned[id] = true
	var record: Variant = config.get_value("records","plane",0.0)
	if _distance(record): best_plane = maxf(best_plane,float(record))

static func _distance(value: Variant) -> bool:
	return (value is int or value is float) and is_finite(float(value)) and value >= 0.0 and value < 120.0

func _save() -> void:
	if _path.is_empty(): return
	_merge_disk()
	var config := ConfigFile.new()
	for id: String in _earned: config.set_value("earned",id,true)
	config.set_value("records","plane",best_plane)
	config.save(_path)

func _award(id: String) -> bool:
	if _earned.has(id): return false
	_earned[id] = true
	return true

func observe_plane(distance: Variant) -> String:
	if not _distance(distance): return ""
	var old := best_plane
	best_plane = maxf(best_plane,float(distance))
	var earned := float(distance) >= 1.0 and _award("first-glide")
	if earned or best_plane > old: _save()
	return "first-glide" if earned else ""

func observe_ball(bottle_phase: String, bottle_streak: int, tennis_streak: int, clean_streak: int) -> Array[String]:
	var ids: Array[String] = []
	if bottle_phase == "landed" and bottle_streak >= 1 and bottle_streak <= 999 and _award("first-flip"): ids.append("first-flip")
	if tennis_streak >= 2 and tennis_streak <= 999 and _award("wall-rally"): ids.append("wall-rally")
	if clean_streak >= 3 and clean_streak <= 999 and _award("clean-wall-rally"): ids.append("clean-wall-rally")
	if not ids.is_empty(): _save()
	return ids

func observe_basket(count: int) -> String:
	if count <= 0 or count > 999 or not _award("first-basket"): return ""
	_save()
	return "first-basket"

func xp() -> int:
	var value := 0
	for id: String in _earned: value += int(BADGES[id][0])
	return value

func level() -> int:
	return 1 + floori(float(xp()) / XP_STEP)

func feature_title(en: bool) -> String:
	if _earned.has("first-flip") and _earned.has("first-basket"):
		return "Мастер трюков" if not en else "Trick shot"
	if _earned.has("first-glide"): return "Пилот" if not en else "Pilot"
	return ""

func badge(id: String, en: bool) -> String:
	return str(BADGES[id][2 if en else 1]) if BADGES.has(id) else ""

func earned() -> Array[String]:
	var result: Array[String] = []
	for id: String in BADGES:
		if _earned.has(id): result.append(id)
	return result
