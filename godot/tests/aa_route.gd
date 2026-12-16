extends SceneTree
## Same full-resolution Camera3D and resident geometry for each multisample level.
## A frame interval includes driver scheduling and presentation, not pure GPU time.
const SCHOOL := preload("res://scenes/world/SchoolWorld.tscn")
const World := preload("res://scripts/world/SchoolWorld.gd")
const N := 150

func _initialize() -> void:
	_run.call_deferred()

func _run() -> void:
	var args := OS.get_cmdline_user_args()
	if DisplayServer.get_name() == "headless" or args.size() != 1 or not args[0].is_absolute_path() or DirAccess.make_dir_recursive_absolute(args[0]) != OK:
		printerr("Requires a graphical display and -- /absolute/output/folder")
		quit(1)
		return
	var world := SCHOOL.instantiate() as World
	world.solo = true
	root.add_child(world)
	var eye := Camera3D.new()
	root.add_child(eye)
	eye.fov = 72
	eye.near = 0.045
	eye.far = 165.0
	eye.current = true
	root.scaling_3d_scale = 1.0
	world.assets.set_reflections(true)
	var deadline := Time.get_ticks_msec() + 45000
	while not world.is_ready_for_play():
		if Time.get_ticks_msec() > deadline or not world.assets.error_message.is_empty():
			quit(2)
			return
		await process_frame
	var report := {"adapter":RenderingServer.get_video_adapter_name(), "samples":N, "resolution":str(root.size), "results":[]}
	for view: String in ["atrium","rail","lockers"]:
		eye.position = world.markers.atrium
		var direction: Vector3 = world.marker_directions.atrium
		if view == "rail":
			eye.position = Vector3(57.98, 2.73, 33.51)
			direction = Vector3(-2.7, 0.26, -2.85)
		if view == "lockers":
			eye.position = Vector3(36.07,5.22,42.94)
			direction = Vector3(-6.0,-0.5,-5.9)
		eye.look_at(eye.position + direction)
		world.track(eye.position - Vector3.UP * 1.62)
		deadline = Time.get_ticks_msec() + 45000
		while not world.is_ready_at(eye.position) or not world.zones._current.is_empty() or (not world.zones.pending.is_empty() and world.zones.resident.size() < world.zones.MAX_RESIDENT):
			if Time.get_ticks_msec() > deadline:
				quit(3)
				return
			await process_frame
		for level in [Viewport.MSAA_DISABLED,Viewport.MSAA_2X,Viewport.MSAA_4X]:
			root.msaa_3d = level
			for i in 30: await RenderingServer.frame_post_draw
			var times: Array[float] = []
			var begin := Time.get_ticks_usec()
			var previous := begin
			for i in N:
				await RenderingServer.frame_post_draw
				var now := Time.get_ticks_usec()
				times.append((now-previous)/1000.0)
				previous = now
			times.sort()
			var id := "%s-%s" % [view,["off","2x","4x"][level]]
			if root.get_texture().get_image().save_png(args[0].path_join(id + ".png")) != OK:
				quit(4)
				return
			var row := {"shot":id,"fps":N*1000000.0/(previous-begin),"p50_ms":times[N/2],"p95_ms":times[floori(N*0.95)],"p99_ms":times[floori(N*0.99)]}
			report.results.append(row)
			print("AA ",row)
	var output := FileAccess.open(args[0].path_join("report.json"),FileAccess.WRITE)
	output.store_string(JSON.stringify(report,"  "))
	output.close()
	quit()
