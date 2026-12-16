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
	float core = exp(-r * 156.0);
	float haze = exp(-r * 23.0);
	ALBEDO = vec3(1.0, 0.515, 0.184);
	ALPHA = core * 0.48 + haze * 0.18;
}
