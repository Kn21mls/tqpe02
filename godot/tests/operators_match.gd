extends "res://tests/room_boot_client.gd"
## node godot/tests/room_boot_pair.mjs operators --objective
## Inherited Boot flow reconnects the guest first. Use gameplay controls for
## two credited takes, consent, the shared 305 timeline, results and retry.

func _other() -> Vector3:
	for peer: Dictionary in room.snapshot.players:
		if peer.id != room.player_id and peer.get("pose") is Array:
			return Vector3(peer.pose[0],peer.pose[1],peer.pose[2])
	return Vector3.INF

func _turn_to_partner() -> bool:
	# The headless display cannot capture a desktop mouse. Use touch drags
	# via the viewport, not a camera transform or an outgoing pose packet.
	var point := Vector2(750,310)
	for i in 10:
		var aim := _other() - _player().global_position
		if not aim.is_finite():
			return false
		var delta := angle_difference(_player().rotation.y,atan2(-aim.x,-aim.z))
		if absf(delta) < 0.06:
			await create_timer(0.4).timeout
			return true
		var touch := InputEventScreenTouch.new()
		touch.index = 1
		touch.position = point
		touch.pressed = true
		root.push_input(touch,true)
		var drag := InputEventScreenDrag.new()
		drag.index = 1
		drag.relative = Vector2(clampf(-delta / (0.0023 * 1.16),-240,240),0)
		drag.position = point + drag.relative
		drag.screen_relative = drag.relative
		root.push_input(drag,true)
		touch.position = drag.position
		touch.pressed = false
		root.push_input(touch,true)
		await process_frame
	return false

func _shoot(filming: bool, take: int) -> bool:
	if filming:
		if not await _turn_to_partner():
			printerr("Aim failed")
			return false
		await _tap(KEY_V)
	if not await _until(func() -> bool: return room.snapshot.game.operators.recording != null,4000):
		printerr("No recording")
		return false
	if filming:
		await create_timer(2.5).timeout
		await _tap(KEY_V)
	else:
		await create_timer(0.75).timeout
		await _tap(KEY_Q if take == 1 else KEY_SPACE)
	if not await _until(func() -> bool: return room.snapshot.game.operators.takeCount == take,4500):
		printerr("Take failed")
		return false
	var assignment: Dictionary = room.snapshot.game.operators.assignment
	print("OPERATORS_TAKE ",take," views=",assignment.views," angles=",assignment.angles," kinds=",assignment.kinds)
	return assignment.kinds.size() >= take and assignment.angles >= take

func _film_and_view(host: bool) -> bool:
	if not await _until(func() -> bool: return _other().is_finite()):
		return false
	if host:
		if not await _await_marker("staged"):
			return false
	else:
		if not await _walk_to(_other() - _player().global_basis.z * 2.03):
			printerr("Staging failed")
			return false
		_mark("staged")
	if not await _shoot(host,1):
		return false
	if host:
		await _tap(KEY_F)
	else:
		if not await _until(func() -> bool: return room.snapshot.game.operators.handoff != null,4000):
			printerr("No consent request")
			return false
		await _tap(KEY_F)
	if not await _until(func() -> bool: return (room.snapshot.game.operators.holder == room.player_id) != host,4000):
		printerr("Consent failed")
		return false
	if not await _shoot(not host,2):
		return false
	if host:
		await _tap(KEY_X)
	if not await _until(func() -> bool: return room.snapshot.game.phase == "final"):
		return false
	var screening: Dictionary = room.snapshot.game.operators
	var mode_node: Node = boot.game.director.active
	if not screening.result.targetReached or not screening.get("duet") or mode_node.finder.cinema != root.get_camera_3d():
		printerr("Assignment incomplete")
		return false
	if host:
		await _tap(KEY_D)
	for cut in [1,2]:
		if not await _until(func() -> bool:
			var state: Dictionary = room.snapshot.game.operators
			return state.view is Dictionary and state.view.get("cut") == cut and mode_node.clip.get("id") == cut and state.clips[cut-1].reviewers == 2,6000):
			printerr("Failed duet cut ",cut)
			return false
		await create_timer(1.0 if cut == 1 else 0.55).timeout
		if mode_node.finder.figures.is_empty() or room.peers.visible or not boot.game.director.stream_focus(Vector3.INF).is_equal_approx(mode_node.finder.lens.global_position):
			printerr("No recorded actor or streaming mismatch")
			return false
		print("OPERATORS_REVIEW cut=",cut," frames=",mode_node.clip.frames.size()," score=",mode_node.clip.score)
	await _tap(KEY_Y)
	return true
