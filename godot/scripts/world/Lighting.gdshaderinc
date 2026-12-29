// RC07 floor receivers and the r2 directional field. The data maps are linear.
// The material library is shared across zones. Drawer, frame and leaf finishes
// carry their roughness, metalness, emission and surface type in CUSTOM0.
uniform sampler2D paint : source_color, hint_default_white, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D floor_1 : filter_linear, repeat_disable;
uniform sampler2D floor_2 : filter_linear, repeat_disable;
uniform sampler2D floor_3 : filter_linear, repeat_disable;
uniform sampler3D energy_field : filter_linear, repeat_disable;
uniform sampler2D evening : filter_linear, repeat_disable;
uniform sampler2D panel_atlas : filter_linear_mipmap, repeat_disable;
uniform bool reflections = true;
uniform float bake_max = 3.9417;
uniform vec4 disturbance = vec4(0.0);
varying vec3 rest_position;
varying vec3 world_normal;
varying vec4 finish;

void vertex() {
	rest_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	world_normal = MODEL_NORMAL_MATRIX * NORMAL;
	finish = CUSTOM0;
}

float panel_energy(vec3 start, vec3 ray, float height, vec2 tile, float rough) {
	float reach = (height - start.y) / max(ray.y, 0.025);
	if (ray.y < 0.025 || reach <= 0.0 || reach > 22.0) { return 0.0; }
	vec2 point = start.xz + ray.xz * reach;
	vec2 uv = (point - vec2(4., 0.)) / vec2(128., 96.);
	if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) { return 0.0; }
	vec2 packed = (clamp(uv, vec2(0.003), vec2(0.997)) + tile) / vec2(3.0, 2.0);
#ifdef PANE
	float energy = textureLod(panel_atlas, packed, 0.0).r;
#else
	float level = log2(max(1.25, reach * rough * 0.83));
	float energy = textureLod(panel_atlas, packed, level).g;
#endif
	return energy * (1.0 - smoothstep(11.0, 22.0, reach));
}

void fragment() {
	vec3 n = normalize(world_normal) * (FRONT_FACING ? 1.0 : -1.0);
	vec3 eye = normalize(CAMERA_POSITION_WORLD - rest_position);
	vec3 base = texture(paint, UV).rgb;
	if (OUTPUT_IS_SRGB) { base *= base; }
	base *= COLOR.rgb * COLOR.rgb;
	bool flooring = finish.a > 0.9;
	if (finish.a > 0.2 && finish.a < 0.7) {
		vec2 grid = rest_position.xz / 0.60;
		if (finish.a > 0.4) { grid = vec2(grid.x - grid.y, grid.x + grid.y) * 0.707107; }
		vec2 grad = max(fwidth(grid), vec2(0.0001));
		vec2 edge = 0.5 - abs(fract(grid) - 0.5);
		vec2 line = 1.0 - smoothstep(vec2(0.0), grad + 0.012, edge);
		float seam = max(line.x, line.y) * (1.0 - smoothstep(0.05, 0.30, max(grad.x, grad.y)));
		base *= 1.0 - seam * 0.27;
	}
	vec4 probe = texture(energy_field, (rest_position.xzy + n.xzy * 0.38) / vec3(140.8, 96.0, 12.0));
	vec2 strength = probe.rg * probe.rg * 1.23;
	vec2 bearing = (probe.ba * 255.0 - 128.0) / 126.0;
	vec3 toward = normalize(vec3(bearing.x, 0.68, bearing.y));
	vec3 light = strength.x * vec3(1.0, 0.986, 0.965) + strength.y * vec3(1.45, 1.0, 0.58);
	vec3 flux = light / (vec3(0.39) + light);
	vec2 uv = (rest_position.xz - vec2(4.0, 0.0)) / vec2(128.0, 96.0);
	vec4 baked = rest_position.y < 2.1 ? texture(floor_1, uv) :
		(rest_position.y < 7.3 ? texture(floor_2, uv) : texture(floor_3, uv));
	vec3 radiance = baked.rgb * baked.rgb * bake_max;
	radiance /= 1.0 + radiance * 0.34;
	float up = max(n.y, 0.0);
	float facing = max(dot(n, toward), 0.0);
	vec3 bounce = vec3(0.085, 0.093, 0.105) + 0.026 * up;
	bounce += flux * (0.27 + 0.56 * facing);
	bounce += radiance * baked.a * (flooring ? 0.29 : 0.096);
	float floor_id = rest_position.y < 3.35 ? 0.0 : (rest_position.y < 7.5 ? 1.0 : 2.0);
	vec2 at = clamp(rest_position.xz / vec2(140.0, 98.0), vec2(0.0015), vec2(0.9985));
	vec4 sheet = texture(evening, vec2(at.x, (at.y + floor_id) / 3.0));
	vec3 wash = mix(vec3(0.40, 0.47, 0.56), vec3(0.29, 0.38, 0.51), sheet.b);
	float rhythm = 0.72 + 0.25 * sin(rest_position.z * 0.62 + rest_position.x * 0.34);
	wash += vec3(0.95, 0.97, 1.0) * sheet.r * rhythm * (1.0 - sheet.b * 0.57);
	wash += vec3(0.04, 0.11, 0.23) * sheet.g;
	vec2 atrium = rest_position.xz - vec2(70.86, 44.76);
	wash += vec3(0.94, 0.52, 0.21) * max(0.0, 1.0 - dot(atrium, atrium) * 0.008) * (1.0 - smoothstep(7.15, 7.6, rest_position.y));
	if (rest_position.y > 7.46 && rest_position.x < 43.9 && rest_position.z < 44.1) {
		wash += vec3(0.25, 0.29, 0.34);
	}
	if (rest_position.z > 74.8 && rest_position.x > 117.45 && rest_position.y < 7.3) {
		vec2 stage = (rest_position.xz - vec2(120.7, 83.85)) * vec2(0.33, 0.187);
		wash *= vec3(0.68, 0.68, 0.79);
		wash += vec3(1.65, 1.04, 0.39) * exp2(-dot(stage, stage) * 1.55);
	}
	if (flooring) { wash *= 1.0 - 0.51 * sheet.a; }
	float loss = disturbance.w * (1.0 - smoothstep(0.61, 3.18, distance(rest_position, disturbance.xyz)));
	float gloss = 1.0 - finish.r;
	float rim = pow(1.0 - clamp(dot(n, eye), 0.0, 1.0), 4.0);
	float sheen = pow(max(0.0, dot(reflect(-eye, n), toward)), 6.0 + gloss * gloss * 72.0);
	vec3 spec = flux * (0.04 + finish.g * 0.32) * gloss * (0.32 + sheen);
	vec3 colour = (base * bounce + spec + rim * gloss * 0.02) * wash + base * finish.b * 2.5;
#ifdef PANE
	bool reflective = reflections;
#else
	bool reflective = reflections && flooring && up > 0.92;
#endif
	if (reflective) {
		vec3 ray = reflect(-eye, n);
		float energy = 0.0;
		if (rest_position.y < 2.95) {
			energy = panel_energy(rest_position, ray, 3.0, vec2(0.,0.), finish.r);
		} else if (rest_position.y < 7.25) {
			energy = max(panel_energy(rest_position, ray, 6.6, vec2(1.,0.), finish.r),
				panel_energy(rest_position, ray, 6.8, vec2(2.,0.), finish.r));
		} else {
			energy = max(panel_energy(rest_position, ray, 9.35, vec2(1.,1.), finish.r),
				panel_energy(rest_position, ray, 11.0, vec2(2.,1.), finish.r));
		}
		colour += vec3(1.0,0.98,0.95) * min(0.15,energy * (0.115 + rim * 1.24));
	}
#ifdef PANE
	colour += vec3(0.08, 0.093, 0.102) * (0.24 + rim);
	ALPHA = clamp(COLOR.a + rim * 0.28, 0.03, 1.0);
#endif
	colour *= 1.0 - 0.76 * loss;
	colour = colour / (1.0 + colour * 0.32);
	ALBEDO = OUTPUT_IS_SRGB ? pow(max(colour, vec3(0.0)), vec3(0.454545)) : colour;
}
