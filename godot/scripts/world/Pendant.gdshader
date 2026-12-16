shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, fog_disabled;

void vertex() {
	// Small quads face the viewer but remain behind walls and slab edges.
	vec4 anchor = MODELVIEW_MATRIX * vec4(0.0, 0.0, 0.0, 1.0);
	anchor.z += 0.047;
	POSITION = PROJECTION_MATRIX * (anchor + vec4(VERTEX.xy, 0.0, 0.0));
}

void fragment() {
	vec2 xy = UV - vec2(0.5);
	float r = dot(xy, xy);
	// Warm glass with a soft but small halo. Leave surrounding contrast
	// intact instead of making the entire atrium look veiled.
	float core = exp(-r * 130.0);
	float glass = exp(-r * 34.0);
	ALBEDO = mix(vec3(1.0, 0.51, 0.18), vec3(1.0, 0.78, 0.45), core);
	ALPHA = core * 0.37 + glass * 0.13;
}
