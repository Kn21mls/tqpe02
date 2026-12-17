## LITE demo: corridor with toggleable VHS + scanlines.
## 1 = VHS   2 = Scanlines   0 = all on/off
## Space = pause walk   H = hide help
## (c) assetsmithpixels - see LICENSE.txt
extends Node3D


@onready var post: RetroPostProcessLite = $RetroPostProcessLite
@onready var help: Label = $HUD/Help
var cam: Camera3D
var flicker_light: OmniLight3D
var walking := true
var t := 0.0


func _ready() -> void:
	_build_world()
	_update_help()

func _make_texture(base: Color, line: Color, bricks: bool) -> ImageTexture:
	var img := Image.create(64, 64, false, Image.FORMAT_RGB8)
	var rng := RandomNumberGenerator.new()
	rng.seed = 1337
	for y in 64:
		for x in 64:
			var c := base * (0.85 + rng.randf() * 0.3)
			if bricks:
				var row := y / 16
				var bx := (x + (8 if row % 2 == 1 else 0)) % 32
				if y % 16 == 0 or bx == 0:
					c = line
			else:
				if x % 32 == 0 or y % 32 == 0:
					c = line
			img.set_pixel(x, y, c)
	return ImageTexture.create_from_image(img)

func _mat(tex: Texture2D, scale: Vector2, emission := Color.BLACK) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_texture = tex
	m.uv1_scale = Vector3(scale.x, scale.y, 1.0)
	m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_NEAREST
	m.roughness = 1.0
	if emission != Color.BLACK:
		m.emission_enabled = true
		m.emission = emission
	return m

func _box(size: Vector3, pos: Vector3, mat: Material) -> void:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	bm.subdivide_width = 2
	bm.subdivide_height = 2
	bm.subdivide_depth = 2
	mi.mesh = bm
	mi.material_override = mat
	mi.position = pos
	add_child(mi)

func _plane(size: Vector2, pos: Vector3, basis: Basis, mat: Material) -> void:
	var mi := MeshInstance3D.new()
	var pm := PlaneMesh.new()
	pm.size = size
	pm.subdivide_width = int(size.x / 2.0)
	pm.subdivide_depth = int(size.y / 2.0)
	mi.mesh = pm
	mi.material_override = mat
	mi.transform = Transform3D(basis, pos)
	add_child(mi)

func _build_world() -> void:
	var brick := _make_texture(Color(0.45, 0.32, 0.26), Color(0.15, 0.13, 0.12), true)
	var tile := _make_texture(Color(0.35, 0.36, 0.3), Color(0.1, 0.1, 0.1), false)
	var wall := _mat(brick, Vector2(40, 3.2) / 2.0)
	var pillar := _mat(brick, Vector2.ONE)
	var floor_m := _mat(tile, Vector2(4, 40) / 2.0)
	var door := _mat(tile, Vector2(1, 2), Color(0.02, 0.0, 0.0))
	var lamp := _mat(tile, Vector2.ONE, Color(1.0, 0.9, 0.6))
	var L := 40.0
	_plane(Vector2(4, L), Vector3(0, 0, -L / 2), Basis.IDENTITY, floor_m)
	_plane(Vector2(4, L), Vector3(0, 3.0, -L / 2), Basis(Vector3.RIGHT, PI), floor_m)
	# walls: plane rotated so its local Y faces inward, size.x along corridor
	_plane(Vector2(L, 3.2), Vector3(-2.0, 1.5, -L / 2), Basis(Vector3(0, 0, -1), Vector3(1, 0, 0), Vector3(0, -1, 0)), wall)
	_plane(Vector2(L, 3.2), Vector3(2.0, 1.5, -L / 2), Basis(Vector3(0, 0, -1), Vector3(-1, 0, 0), Vector3(0, 1, 0)), wall)
	_box(Vector3(4, 3.2, 0.2), Vector3(0, 1.5, -L), door)
	for i in 6:
		var z := -4.0 - i * 6.0
		_box(Vector3(0.4, 3.0, 0.4), Vector3(-1.8, 1.5, z), pillar)
		_box(Vector3(0.4, 3.0, 0.4), Vector3(1.8, 1.5, z), pillar)
		_box(Vector3(0.6, 0.05, 0.3), Vector3(0, 2.98, z + 3.0), lamp)
		var ol := OmniLight3D.new()
		ol.position = Vector3(0, 2.6, z + 3.0)
		ol.light_color = Color(1.0, 0.85, 0.6)
		ol.omni_range = 7.0
		ol.light_energy = 1.4
		add_child(ol)
		if i == 2:
			flicker_light = ol
	# a crate and a "figure" at the end of the hall
	_box(Vector3(0.8, 0.8, 0.8), Vector3(1.2, 0.4, -14), _mat(tile, Vector2.ONE))
	_box(Vector3(0.5, 1.8, 0.3), Vector3(0.0, 0.9, -37), _mat(tile, Vector2.ONE * 0.2, Color(0.0, 0.0, 0.0)))

	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color(0.0, 0.0, 0.0)
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.25, 0.25, 0.3)
	env.fog_enabled = true
	env.fog_light_color = Color(0.02, 0.02, 0.03)
	env.fog_density = 0.06
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)

	cam = Camera3D.new()
	cam.fov = 70
	cam.position = Vector3(0, 1.6, -1)
	add_child(cam)
	cam.make_current()

func _process(delta: float) -> void:
	t += delta
	if walking:
		var z := -1.0 - fmod(t * 1.5, 30.0)
		cam.position = Vector3(sin(t * 1.7) * 0.08, 1.6 + abs(sin(t * 3.4)) * 0.05, z)
		cam.rotation = Vector3(0, sin(t * 0.5) * 0.15, sin(t * 1.7) * 0.01)
	if flicker_light:
		flicker_light.light_energy = 0.0 if fmod(t * 7.3, 3.0) < 0.35 else 1.4

func set_effects(vhs: bool, scan: bool) -> void:
	post.vhs_enabled = vhs
	post.scanlines_enabled = scan

func _unhandled_input(event: InputEvent) -> void:
	if not (event is InputEventKey and event.pressed and not event.echo):
		return
	match event.keycode:
		KEY_1: post.vhs_enabled = not post.vhs_enabled
		KEY_2: post.scanlines_enabled = not post.scanlines_enabled
		KEY_0:
			var any_on := post.vhs_enabled or post.scanlines_enabled
			set_effects(not any_on, not any_on)
		KEY_SPACE: walking = not walking
		KEY_H: help.visible = not help.visible
	_update_help()

func _update_help() -> void:
	if not help or not post:
		return
	var f := func(b: bool) -> String: return "ON " if b else "off"
	help.text = "[1] VHS %s  [2] SCANLINES %s
[0] all  [SPACE] walk  [H] hide
LITE - full pack: CRT curvature, dither, PSX jitter + affine" % [
		f.call(post.vhs_enabled), f.call(post.scanlines_enabled)]