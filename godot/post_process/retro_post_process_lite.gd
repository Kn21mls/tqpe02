## Analog Horror VHS Shader Pack LITE - VHS + scanlines post-process.
## Add retro_post_process_lite.tscn to any scene. Full pack adds CRT curvature,
## aperture mask, vignette, ordered dithering, PSX vertex jitter + affine warping.
## (c) assetsmithpixels - see LICENSE.txt
class_name RetroPostProcessLite
extends CanvasLayer

@export var vhs_enabled := true:
	set(v): vhs_enabled = v; _sync()
@export var scanlines_enabled := true:
	set(v): scanlines_enabled = v; _sync()
@export_range(0.0, 1.0) var vhs_intensity := 1.0:
	set(v): vhs_intensity = v; _sync()
@export_range(0.0, 1.0) var scanline_strength := 0.45:
	set(v): scanline_strength = v; _sync()

var _vhs_mat := ShaderMaterial.new()
var _scan_mat := ShaderMaterial.new()
var _passes := {}

func _ready() -> void:
	_vhs_mat.shader = preload("res://vhs_shader_pack_lite/shaders/vhs.gdshader")
	_scan_mat.shader = preload("res://vhs_shader_pack_lite/shaders/scanlines.gdshader")
	_passes["vhs"] = _add_pass(_vhs_mat)
	_passes["scan"] = _add_pass(_scan_mat)
	_sync()

func _add_pass(mat: ShaderMaterial) -> Array:
	var bbc := BackBufferCopy.new()
	bbc.copy_mode = BackBufferCopy.COPY_MODE_VIEWPORT
	add_child(bbc)
	var rect := ColorRect.new()
	rect.material = mat
	rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	rect.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(rect)
	return [bbc, rect]

func _sync() -> void:
	if _passes.is_empty():
		return
	for n in _passes["vhs"]: n.visible = vhs_enabled
	for n in _passes["scan"]: n.visible = scanlines_enabled
	_vhs_mat.set_shader_parameter("intensity", vhs_intensity)
	_scan_mat.set_shader_parameter("scanline_strength", scanline_strength)
