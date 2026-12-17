// Analog Horror VHS Shader Pack LITE - CRT scanlines
// Want curvature, aperture mask, PSX jitter, affine warping and dithering? Get the full pack.
// (c) assetsmithpixels - see LICENSE.txt
shader_type canvas_item;

uniform sampler2D screen_tex : hint_screen_texture, filter_linear, repeat_disable;
uniform float scanline_strength : hint_range(0.0, 1.0) = 0.45;
uniform float scanline_count : hint_range(0.0, 1080.0) = 0.0; // 0 = half the screen height
uniform float brightness : hint_range(0.5, 2.0) = 1.2;

void fragment() {
	vec3 col = texture(screen_tex, SCREEN_UV).rgb;
	float lines = scanline_count > 0.0 ? scanline_count : 0.5 / SCREEN_PIXEL_SIZE.y;
	float s = sin(SCREEN_UV.y * lines * 6.2831853) * 0.5 + 0.5;
	col *= (1.0 - scanline_strength * (1.0 - s)) * brightness;
	COLOR = vec4(col, 1.0);
}
