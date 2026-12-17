extends SceneTree
## Export the same .bin buffers and imported GPU textures as the native build.
## No scripts, project settings or unlisted files can enter the deferred PCKs.
const WORLD := "res://assets/world/generated/"

func _initialize() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() != 1 or not _write_packs(args[0]):
		printerr("Failed to pack the Web school resources. Re-run import.")
		quit(1)
	else:
		quit(0)

func _write_packs(destination: String) -> bool:
	var index: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(WORLD + "index.json"))
	var shared := PCKPacker.new()
	var solo := PCKPacker.new()
	if shared.pck_start(destination.path_join("shared.pck")) != OK \
			or solo.pck_start(destination.path_join("solo.pck")) != OK:
		return false
	if shared.add_file(WORLD + "index.json", WORLD + "index.json") != OK:
		return false
	var names: Array = index.hashes.keys()
	names.sort()
	for name: String in names:
		var source := WORLD + name
		if name.ends_with(".bin"):
			var pack := solo if name.begins_with("solo-") else shared
			if pack.add_file(source, source) != OK: return false
		elif not _texture(shared, source):
			printerr("Missing or unsupported texture import: ", source)
			return false
	return shared.flush() == OK and solo.flush() == OK

func _texture(pack: PCKPacker, source: String) -> bool:
	var config := ConfigFile.new()
	if config.load(source + ".import") != OK: return false
	var imported := str(config.get_value("remap", "path", ""))
	if config.get_value("remap","type","") != "CompressedTexture2D" \
			or imported.get_base_dir() != "res://.godot/imported" \
			or not imported.ends_with(".ctex") or not FileAccess.file_exists(imported):
		return false
	# Only keep the runtime remap. The editor UID is random on a clean import.
	var remap := '[remap]\nimporter="texture"\ntype="CompressedTexture2D"\npath="%s"\n' % imported
	return pack.add_file(imported, imported) == OK \
			and pack.add_file_from_buffer(source + ".import", remap.to_utf8_buffer()) == OK
