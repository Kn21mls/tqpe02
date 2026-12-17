extends RefCounted
## Packed static collision face [first, end, kind] runs. This only chooses
## local audio; it never changes a collision layer, body, or room snapshot.

const METADATA := &"nis_footstep_runs"
const BANKS: Array[StringName] = [&"hard",&"wood",&"soft",&"sport",&"lino"]

static func validated_runs(raw: Variant, face_count: int) -> PackedInt32Array:
	if not raw is Array or raw.size() % 3 != 0 or raw.size() > face_count * 3:
		return PackedInt32Array()
	var runs := PackedInt32Array()
	var previous := 0
	for i in range(0,raw.size(),3):
		for j in range(i,i+3):
			if (not raw[j] is int and not raw[j] is float) or not is_finite(float(raw[j])) \
					or float(raw[j]) < 0.0 or float(raw[j]) > maxi(face_count,BANKS.size()) \
					or floorf(float(raw[j])) != float(raw[j]):
				return PackedInt32Array()
		var first := int(raw[i])
		var end := int(raw[i+1])
		var kind := int(raw[i+2])
		if first < previous or end <= first or end > face_count or kind <= 0 or kind >= BANKS.size():
			return PackedInt32Array()
		runs.append(first)
		runs.append(end)
		runs.append(kind)
		previous = end
	return runs


static func for_hit(hit: Dictionary) -> StringName:
	var body: Variant = hit.get("collider")
	var face := int(hit.get("face_index",-1))
	if face < 0 or not body is StaticBody3D or not body.has_meta(METADATA):
		return &"hard"
	var normal: Vector3 = hit.get("normal",Vector3.ZERO)
	if normal.y < 0.55:
		return &"hard"
	var runs: PackedInt32Array = body.get_meta(METADATA)
	var lo := 0
	var hi := runs.size() / 3
	while lo < hi:
		var mid := (lo + hi) >> 1
		var start := mid * 3
		if face < runs[start]:
			hi = mid
		elif face >= runs[start+1]:
			lo = mid + 1
		else:
			return BANKS[runs[start+2]]
	return &"hard"
