extends RefCounted
## Private playback of the legacy Student v3 crouch fit. Preserve source
## tracks; bake only hips translation and the two leg chains into a copy.
const SAMPLES := 32
const SUPPORT := 0.625
const TRAVEL := 0.50
const UPPER := 0.43
const LOWER := 0.41
const FLOOR_ANKLE := 0.0925


static func rate(duration: float, speed: float) -> float:
	return clampf(speed * SUPPORT * duration / TRAVEL, 0.08, 2.4)


static func bake(source: Animation, bones: Skeleton3D, walking: bool) -> Animation:
	var hip := bones.find_bone("hips")
	if hip < 0 or source.length <= 0.0:
		return null
	var rest := bones.get_bone_global_rest(hip)
	if not rest.origin.is_equal_approx(Vector3(0,0.95,0)) or not rest.basis.is_equal_approx(Basis.IDENTITY):
		return null
	var hip_position := _track(source, &"hips", Animation.TYPE_POSITION_3D)
	var hip_rotation := _track(source, &"hips", Animation.TYPE_ROTATION_3D)
	if hip_position < 0 or hip_rotation < 0:
		return null
	var chains: Array[Dictionary] = []
	for side: String in ["L", "R"]:
		var thigh := bones.find_bone("thigh."+side)
		var shin := bones.find_bone("shin."+side)
		var foot := bones.find_bone("foot."+side)
		if mini(thigh,mini(shin,foot)) < 0 or bones.get_bone_parent(thigh) != hip 				or bones.get_bone_parent(shin) != thigh or bones.get_bone_parent(foot) != shin:
			return null
		var sign_ := 1.0 if side == "L" else -1.0
		var thigh_rest := bones.get_bone_rest(thigh).origin
		if thigh_rest.distance_to(Vector3(sign_*0.095,-0.02,0)) > 0.001 				or bones.get_bone_rest(shin).origin.distance_to(Vector3.UP*UPPER) > 0.001 				or bones.get_bone_rest(foot).origin.distance_to(Vector3.UP*LOWER) > 0.001 				or bones.get_bone_global_rest(foot).origin.distance_to(Vector3(sign_*0.095,0.09,0)) > 0.001:
			return null
		var tracks := PackedInt32Array()
		var bases: Array[Quaternion] = []
		for joint: int in [thigh,shin,foot]:
			var path := StringName(bones.get_bone_name(joint))
			var rotation := _track(source,path,Animation.TYPE_ROTATION_3D)
			if rotation < 0: return null
			tracks.push_back(rotation)
			bases.append(bones.get_bone_global_rest(joint).basis.orthonormalized().get_rotation_quaternion())
		chains.append({"tracks":tracks, "bases":bases, "rest":thigh_rest, "sign":sign_})
	var clip := source.duplicate() as Animation
	_clear(clip,hip_position)
	for chain in chains:
		for track: int in chain.tracks: _clear(clip,track)
	for i in SAMPLES+1:
		var u := float(i)/SAMPLES
		var time := u*source.length
		var hips := Vector3(sin(TAU*(u+0.0625))*0.019 if walking else 0.0,
			0.625-(0.010 if walking else 0.004)*(1.0-cos(TAU*2.0*u)), 0.122 if walking else 0.138)
		var hip_q := source.rotation_track_interpolate(hip_rotation,time).normalized()
		clip.position_track_insert_key(hip_position,time,hips)
		for side in chains.size():
			var chain := chains[side]
			var phase := fposmod(u+side*0.5,1.0)
			var swing := maxf(0.0,(phase-SUPPORT)/(1.0-SUPPORT)) if walking else 0.0
			var ease := swing*swing*(3.0-2.0*swing)
			var ankle := Vector3(chain.sign*0.124,
				FLOOR_ANKLE+(0.102*sin(PI*swing)**2 if walking else 0.0),
				TRAVEL*(phase/SUPPORT-0.5-ease/SUPPORT) if walking else 0.0)
			var anchor: Vector3 = hip_q*chain.rest+hips
			var delta := ankle-anchor
			var reach := delta.length()
			if reach <= 0.001 or reach >= UPPER+LOWER: return null
			var forward := delta/reach
			var pole := (Vector3.FORWARD-forward*forward.dot(Vector3.FORWARD)).normalized()
			var along := (UPPER*UPPER-LOWER*LOWER+reach*reach)/(2.0*reach)
			var knee := anchor+forward*along+pole*sqrt(maxf(0.0,UPPER*UPPER-along*along))
			var thigh_q: Quaternion = Quaternion(Vector3.DOWN,(knee-anchor).normalized())*chain.bases[0]
			var shin_q: Quaternion = Quaternion(Vector3.DOWN,(ankle-knee).normalized())*chain.bases[1]
			clip.rotation_track_insert_key(chain.tracks[0],time,hip_q.inverse()*thigh_q)
			clip.rotation_track_insert_key(chain.tracks[1],time,thigh_q.inverse()*shin_q)
			clip.rotation_track_insert_key(chain.tracks[2],time,shin_q.inverse()*chain.bases[2])
	return clip


static func _track(clip: Animation, joint: StringName, type: Animation.TrackType) -> int:
	for i in clip.get_track_count():
		var path := clip.track_get_path(i)
		if path.get_subname_count() == 1 and path.get_subname(0) == joint and clip.track_get_type(i) == type:
			return i
	return -1


static func _clear(clip: Animation, track: int) -> void:
	for i in range(clip.track_get_key_count(track)-1,-1,-1):
		clip.track_remove_key(track,i)
	clip.track_set_interpolation_type(track,Animation.INTERPOLATION_LINEAR)
