shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, fog_disabled;

void vertex() {
	// Small quads face the viewer but remain behind walls and slab edges.
	vec4 anchor = MODELVIEW_MATRIX * vec4(0.0, 0.0, 0.0, 1.0);
	anchor.xyz -= normalize(anchor.xyz + vec3(0.00001)) * 0.085;
	float pixels = clamp(345.0 / max(0.1, -anchor.z), 3.0, 74.0);
	POSITION = PROJECTION_MATRIX * anchor;
	POSITION.xy += (UV - vec2(0.5)) * pixels * 2.0 / VIEWPORT_SIZE * POSITION.w;
}

void fragment() {
	vec2 xy = UV - vec2(0.5);
	float r = dot(xy, xy);
	ALBEDO = vec3(1.0, 0.54, 0.18);
	ALPHA = (0.13*exp(-19.0*r) + 0.42*exp(-230.0*r)) * (1.0 - smoothstep(0.17, 0.25, r));
}
