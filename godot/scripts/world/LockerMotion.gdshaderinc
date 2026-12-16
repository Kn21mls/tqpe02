// Stable RC07 packed leaf IDs in UV2; these zone vertices are in world space.
// Only a single local camera can occupy a locker. The server physics, material,
// neighboring leaves and the steel box do not move with this visual animation.
uniform float swing_leaf_id = 0.0;
uniform vec4 swing_origin_angle = vec4(0.0);

void move_locker_leaf(inout vec3 vertex, inout vec3 normal, float id) {
	if (swing_leaf_id < 0.5 || abs(id - swing_leaf_id) > 0.25) { return; }
	vec2 p = vertex.xz - swing_origin_angle.xz;
	float c = cos(swing_origin_angle.w);
	float s = sin(swing_origin_angle.w);
	mat2 swing = mat2(vec2(c, -s), vec2(s, c));
	vertex.xz = swing_origin_angle.xz + swing * p;
	normal.xz = swing * normal.xz;
}
