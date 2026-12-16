extends SceneTree
## Executed against exported Web bytes, not the editor's res:// directory.
const WORLD := "res://assets/world/generated/"
const WebWorld := preload("res://scripts/session/web_world.gd")
const SchoolAudio := preload("res://scripts/session/school_audio.gd")

func _initialize() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() != 1 or not _verify(args[0]):
		printerr("WEB_PACKS FAIL: missing, duplicated or corrupt Web asset")
		quit(1)
	else:
		quit(0)

func _verify(directory: String) -> bool:
	if FileAccess.file_exists(WORLD + "index.json") or FileAccess.file_exists(WORLD + "field.bin"):
		return false
	var bank := FileAccess.get_file_as_bytes(SchoolAudio.BANK_PATH)
	var expected := SchoolAudio.SLOT_BYTES * SchoolAudio.SLOT_COUNT
	if bank.size() < 5 or bank.slice(0, 4).get_string_from_ascii() != "NFA1" \
		or bank.slice(4).decompress(expected, FileAccess.COMPRESSION_DEFLATE).size() != expected:
		printerr("Original recorded school sound bank missing from the menu PCK")
		return false
	var manifest: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(WebWorld.MANIFEST))
	if manifest.get("version") != 1: return false
	if not _mount(directory, "shared", manifest.shared): return false
	var index: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(WORLD + "index.json"))
	var textures := 0
	var buffers := 0
	var solo := 0
	for name: String in index.hashes:
		if not name.ends_with(".bin"):
			var texture := load(WORLD + name) as Texture2D
			if not texture or texture.get_width() <= 0 or texture.get_height() <= 0: return false
			textures += 1
		elif name.begins_with("solo-"):
			if FileAccess.file_exists(WORLD + name): return false
		elif FileAccess.get_sha256(WORLD + name) == index.hashes[name]:
			buffers += 1
		else:
			return false
	if not _mount(directory, "solo", manifest.solo): return false
	for name: String in index.hashes:
		if not name.begins_with("solo-"): continue
		if FileAccess.get_sha256(WORLD + name) != index.hashes[name]: return false
		solo += 1
	if textures == 0 or buffers == 0 or solo == 0: return false
	print("WEB_PACKS PASS: %d textures, %d shared and %d Solo buffers, original foley, digest/size guards" % [
		textures, buffers, solo])
	return true

func _mount(directory: String, kind: String, pack: Dictionary) -> bool:
	var path := directory.path_join("rc07-%s-%s.pck" % [kind, pack.sha256])
	if WebWorld.mount_verified(path, pack.sha256, int(pack.size) + 1): return false
	if WebWorld.mount_verified(path, "0".repeat(64), int(pack.size)): return false
	return WebWorld.mount_verified(path, pack.sha256, int(pack.size))
