extends RefCounted
## The generated map is read-only. Door motion and zone residency live outside it.

const ROOT := "res://assets/world/generated/"
const PIN := "dd9b24c8d628e0aac8775b1f3d6ed13881e957d46869c39babedc2abccd8f5da"
const SOLID := preload("res://scripts/world/School.gdshader")
const GLASS := preload("res://scripts/world/Glass.gdshader")
const LOCKER := preload("res://scripts/world/Locker.gdshader")
var manifest: Dictionary
var materials: Dictionary = {}
var field: ImageTexture3D
var evening: ImageTexture
var panels: Texture2D
var disturbance := Vector4.ZERO
var reflections := true
var room_305_power := false
var doorway_light := Vector4.ZERO
var floors: Array[Texture2D] = []
var error_message := ""


static func vector(row: Array) -> Vector3:
	return Vector3(row[0], row[1], row[2])


static func matrix(row: Array) -> Transform3D:
	return Transform3D(Vector3(row[0], row[1], row[2]), Vector3(row[4], row[5], row[6]),
		Vector3(row[8], row[9], row[10]), Vector3(row[12], row[13], row[14]))


func open(solo := false) -> bool:
	var file := FileAccess.open(ROOT + "index.json", FileAccess.READ)
	if file == null:
		return fail("Missing RC07 index. Run node godot/tools/world.mjs before importing.")
	var data: Variant = JSON.parse_string(file.get_as_text())
	if not data is Dictionary or data.get("format") != 1:
		return fail("Unsupported RC07 index")
	manifest = data
	if solo:
		if not manifest.get("solo") is Dictionary:
			return fail("Missing local RC07 overlays. Regenerate with node godot/tools/world.mjs.")
		manifest.merge(manifest.solo, true)
	manifest.erase("solo")
	if manifest.map.geometry.sha256 != PIN or manifest.navigation.version != manifest.map.version \
			or manifest.audit.geometrySha256 != PIN or manifest.audit.mapVersion != manifest.map.version \
			or manifest.navigation.geometrySha256 != PIN:
		return fail("RC07 geometry / navigation version mismatch")
	var bytes := decode("field.bin", 256 * 192 * 24 * 4)
	if bytes.is_empty():
		return false
	if DisplayServer.get_name() != "headless":
		var slices: Array[Image] = []
		var stride := 256 * 192 * 4
		for i in 24:
			slices.append(Image.create_from_data(256, 192, false, Image.FORMAT_RGBA8,
				bytes.slice(i * stride, (i + 1) * stride)))
		field = ImageTexture3D.new()
		if field.create(Image.FORMAT_RGBA8, 256, 192, 24, false, slices) != OK:
			return fail("Failed to upload the RC07 light field")
		var pixels := decode("evening.bin", 560 * 392 * 3 * 4)
		if pixels.is_empty():
			return false
		evening = ImageTexture.create_from_image(Image.create_from_data(560, 392 * 3, false, Image.FORMAT_RGBA8, pixels))
		panels = load(ROOT + "night-panels.png") as Texture2D
		if panels == null:
			return fail("Missing RC07 panel atlas")
		for i in range(1, 4):
			var floor_map := load(ROOT + "floor-light-f%d.png" % i) as Texture2D
			if floor_map == null:
				return fail("Missing RC07 irradiance receiver")
			floors.append(floor_map)
	return true


func fail(message: String) -> bool:
	error_message = message
	push_error(message)
	return false


func _hash(data: PackedByteArray) -> String:
	var digest := HashingContext.new()
	digest.start(HashingContext.HASH_SHA256)
	digest.update(data)
	return digest.finish().hex_encode()


func decode(file: String, length: int) -> PackedByteArray:
	if length <= 0 or length > 64 * 1024 * 1024 or not manifest.hashes.has(file):
		fail("Invalid RC07 buffer descriptor " + file)
		return PackedByteArray()
	var packed := FileAccess.get_file_as_bytes(ROOT + file)
	if packed.is_empty() or _hash(packed) != manifest.hashes[file]:
		fail("RC07 buffer hash mismatch " + file)
		return PackedByteArray()
	var plain := packed.decompress(length, FileAccess.COMPRESSION_DEFLATE)
	if plain.size() != length:
		fail("RC07 buffer length mismatch " + file)
		return PackedByteArray()
	return plain


# Local overlays share long unchanged spans with the immutable server tile.
# Check both source files and the reassembled bytes before deserializing.
func block(descriptor: Dictionary) -> PackedByteArray:
	if not descriptor.has("delta"):
		return decode(descriptor.file, descriptor.rawBytes)
	var delta: Dictionary = descriptor.delta
	var size := int(descriptor.rawBytes)
	var ops: Array = delta.ops
	if size <= 0 or size > 64 * 1024 * 1024 or ops.size() > 8192 or ops.size() % 2 != 0:
		fail("Invalid RC07 overlay " + descriptor.file)
		return PackedByteArray()
	var base := decode(delta.base, delta.length)
	var changed := decode(descriptor.file, delta.literals)
	if base.is_empty() or changed.is_empty():
		return PackedByteArray()
	var result := PackedByteArray()
	var offset := 0
	for i in range(0, ops.size(), 2):
		var from := int(ops[i])
		var count := int(ops[i + 1])
		if count < 1 or count > size - result.size() or from < -1 \
				or (from == -1 and count > changed.size() - offset) \
				or (from >= 0 and count > base.size() - from):
			fail("Invalid RC07 overlay range " + descriptor.file)
			return PackedByteArray()
		if from == -1:
			result.append_array(changed.slice(offset, offset + count))
			offset += count
		else:
			result.append_array(base.slice(from, from + count))
	if offset != changed.size() or result.size() != size or _hash(result) != delta.sha256:
		fail("RC07 overlay hash mismatch " + descriptor.file)
		return PackedByteArray()
	return result


func read_surfaces(descriptor: Dictionary, retry_missing := false) -> Array:
	# Defer transient missing files to the next pump. A bad digest is terminal:
	# never install a partial or wrong-version resource into a live round.
	if retry_missing and not FileAccess.file_exists(ROOT + descriptor.file):
		return []
	var raw := block(descriptor)
	if raw.is_empty():
		return []
	var surfaces: Variant = bytes_to_var(raw)
	if not surfaces is Array:
		fail("Malformed mesh data in " + descriptor.file)
		return []
	return surfaces


func material(part: Dictionary) -> ShaderMaterial:
	var locker: bool = part.get("lockerLeaf", false)
	var slot: String = ("locker/" if locker else ("pane/" if part.glass else "solid/")) + part.texture
	if materials.has(slot):
		return materials[slot]
	var mat := ShaderMaterial.new()
	mat.shader = LOCKER if locker else (GLASS if part.glass else SOLID)
	if not part.texture.is_empty():
		var paint := load(ROOT + part.texture) as Texture2D
		if paint == null:
			fail("Missing RC07 material " + part.texture)
		mat.set_shader_parameter("paint", paint)
	mat.set_shader_parameter("energy_field", field)
	mat.set_shader_parameter("evening", evening)
	mat.set_shader_parameter("panel_atlas", panels)
	mat.set_shader_parameter("disturbance", disturbance)
	mat.set_shader_parameter("reflections", reflections)
	mat.set_shader_parameter("room_305_power", 1.0 if room_305_power else 0.0)
	mat.set_shader_parameter("doorway_light", doorway_light)
	mat.set_shader_parameter("bake_max", manifest.bake.max)
	for i in floors.size():
		mat.set_shader_parameter("floor_%d" % (i + 1), floors[i])
	materials[slot] = mat
	return mat


func mesh_for(part: Dictionary, data: Array) -> ArrayMesh:
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = data[0]
	arrays[Mesh.ARRAY_NORMAL] = data[1]
	arrays[Mesh.ARRAY_TEX_UV] = data[2]
	arrays[Mesh.ARRAY_TEX_UV2] = data[3]
	arrays[Mesh.ARRAY_COLOR] = data[4]
	arrays[Mesh.ARRAY_CUSTOM0] = data[5]
	arrays[Mesh.ARRAY_INDEX] = data[6]
	var mesh := ArrayMesh.new()
	# The near geometry is never replaced. Godot chooses an index-only LOD
	# per view by the closest point of this decoration's world-space bounds.
	var lods := {}
	if part.has("lod"):
		if data.size() != 8 or not data[7] is PackedInt32Array or data[7].size() != int(part.lod.triangles) * 3:
			fail("Malformed decoration LOD")
			return mesh
		lods[float(part.lod.error)] = data[7]
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays, [], lods,
		Mesh.ARRAY_CUSTOM_RGBA8_UNORM << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT)
	if DisplayServer.get_name() != "headless":
		mesh.surface_set_material(0, material(part))
	return mesh


func add_part(parent: Node3D, part: Dictionary, data: Array) -> ArrayMesh:
	var mesh := mesh_for(part, data)
	var visual := MeshInstance3D.new()
	visual.mesh = mesh
	visual.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(visual)
	return mesh


func set_disturbance(value: Vector4) -> void:
	if value.is_equal_approx(disturbance):
		return
	disturbance = value
	for mat: ShaderMaterial in materials.values():
		mat.set_shader_parameter("disturbance", disturbance)


func set_reflections(enabled: bool) -> void:
	if enabled == reflections:
		return
	reflections = enabled
	for mat: ShaderMaterial in materials.values():
		mat.set_shader_parameter("reflections", enabled)


# Shared by all existing receivers and applied to materials that stream in later.
func set_room_305_power(enabled: bool) -> void:
	if enabled == room_305_power:
		return
	room_305_power = enabled
	for mat: ShaderMaterial in materials.values():
		mat.set_shader_parameter("room_305_power", 1.0 if enabled else 0.0)


func set_doorway_light(value: Vector4) -> void:
	if value.distance_squared_to(doorway_light) < 0.0001:
		return
	doorway_light = value
	for mat: ShaderMaterial in materials.values():
		mat.set_shader_parameter("doorway_light", doorway_light)



# Locker motion is local to the shader variant and leaves collision unchanged.
func set_locker_swing(id: int, pivot: Vector3, angle: float) -> void:
	for slot: String in materials:
		if slot.begins_with("locker/"):
			var mat: ShaderMaterial = materials[slot]
			mat.set_shader_parameter("swing_leaf_id", float(id))
			mat.set_shader_parameter("swing_origin_angle", Vector4(pivot.x, pivot.y, pivot.z, angle))
