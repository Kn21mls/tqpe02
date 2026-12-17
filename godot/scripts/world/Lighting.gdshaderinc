// Local lighting for the pinned RC07 school. The 3D field gives direction and
// intensity, the floor receivers give bounce, and the 2D evening sheet gives
// the shape of light around fittings/windows and the contact under furniture.
// The school uses one unshaded pass to keep the Web renderer predictable.
uniform sampler2D paint : source_color, hint_default_white, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D floor_1 : filter_linear, repeat_disable;
uniform sampler2D floor_2 : filter_linear, repeat_disable;
uniform sampler2D floor_3 : filter_linear, repeat_disable;
uniform sampler3D energy_field : filter_linear, repeat_disable;
uniform sampler2D evening : filter_linear, repeat_disable;
uniform sampler2D panel_atlas : filter_linear_mipmap, repeat_disable;
uniform bool reflections = true;
uniform float bake_max = 3.9417;
uniform float room_305_power = 0.0;
uniform vec4 disturbance = vec4(0.0);
uniform vec4 doorway_light = vec4(0.0);
varying vec3 rest_position;
varying vec3 world_normal;
varying vec4 finish;
#ifdef PANE
varying float transom_coverage;
#endif

#ifdef LOCKER_LEAF
#include "res://scripts/world/LockerMotion.gdshaderinc"
#endif
void vertex() {
#ifdef LOCKER_LEAF
	move_locker_leaf(VERTEX, NORMAL, UV2.x);
#endif
	rest_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	world_normal = MODEL_NORMAL_MATRIX * NORMAL;
	finish = CUSTOM0;
#ifdef PANE
	// The same vertex mask as the Three.js glazing, rather than a pixel-height
	// cut that tints the upper half of a full-height window.
	float floor_base = rest_position.y < 3.3 ? 0.0 : (rest_position.y < 7.4 ? 3.55 : 7.65);
	float pane_height = rest_position.y - floor_base;
	transom_coverage = smoothstep(1.94, 2.14, pane_height) *
		(1.0 - smoothstep(2.95, 3.35, pane_height));
#endif
}

bool inside_map(vec2 uv) {
	return all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0)));
}

void floor_receivers(vec2 uv, vec2 atlas_uv, float floor_id, out vec4 irradiance, out vec4 sheet) {
	irradiance = vec4(0.0);
	sheet = vec4(0.0);
	if (inside_map(uv)) {
		irradiance = floor_id < 0.5 ? texture(floor_1, uv) :
			(floor_id < 1.5 ? texture(floor_2, uv) : texture(floor_3, uv));
	}
	if (inside_map(atlas_uv)) {
		vec2 at = clamp(atlas_uv, vec2(0.0015), vec2(0.9985));
		sheet = texture(evening, vec2(at.x, (at.y + floor_id) / 3.0));
	}
}

void continuous_receivers(vec2 uv, vec2 atlas_uv, float height, float floor_id, out vec4 irradiance, out vec4 sheet) {
	// Tall walls and stairs cross the boundaries between floor bakes. Blend
	// only in the gaps between storeys; each actual floor keeps its own bake.
	float lower = smoothstep(3.18, 3.51, height);
	float upper = smoothstep(7.36, 7.63, height);
	if (lower > 0.0 && lower < 1.0 || upper > 0.0 && upper < 1.0) {
		float first = lower < 1.0 ? 0.0 : 1.0;
		float weight = lower < 1.0 ? lower : upper;
		vec4 other_irradiance;
		vec4 other_sheet;
		floor_receivers(uv, atlas_uv, first, irradiance, sheet);
		floor_receivers(uv, atlas_uv, first + 1.0, other_irradiance, other_sheet);
		irradiance = mix(irradiance, other_irradiance, weight);
		sheet = mix(sheet, other_sheet, weight);
	} else {
		floor_receivers(uv, atlas_uv, floor_id, irradiance, sheet);
	}
}

float physics_classroom(vec2 point) {
	vec2 diag = vec2(point.x - point.y, point.x + point.y);
	return smoothstep(-21.05, -20.68, diag.x) * (1.0 - smoothstep(-10.8, -9.35, diag.x)) *
		smoothstep(37.4, 37.9, diag.y) * (1.0 - smoothstep(67.5, 67.98, diag.y));
}

float fixture_loss(vec3 point) {
	if (disturbance.w <= 0.0) { return 0.0; }
	vec3 d = point - disturbance.xyz;
	return disturbance.w * (1.0 - smoothstep(0.30, 7.0, dot(d.xz, d.xz))) *
		(1.0 - smoothstep(2.65, 3.26, abs(d.y)));
}

float panel_energy(vec3 start, vec3 ray, float height, vec2 tile, float rough) {
	float reach = (height - start.y) / max(ray.y, 0.025);
	if (ray.y < 0.025 || reach <= 0.0 || reach > 22.0) { return 0.0; }
	vec2 point = start.xz + ray.xz * reach;
	vec2 uv = (point - vec2(4.0, 0.0)) / vec2(128.0, 96.0);
	if (!inside_map(uv)) { return 0.0; }
	// Numeric atlas: R is direct fixture coverage and G is its diffuse halo.
	vec2 packed = (clamp(uv, vec2(0.003), vec2(0.997)) + tile) / vec2(3.0, 2.0);
	float level = log2(max(1.0, reach * (0.28 + rough * 1.44)));
	vec2 sample_light = textureLod(panel_atlas, packed, level).rg;
#ifdef PANE
	float energy = dot(sample_light, vec2(0.68, 0.32));
#else
	float energy = sample_light.g;
#endif
	if (height > 6.4 && height < 7.0) { energy *= 1.0 - 0.91 * physics_classroom(point); }
	energy *= 1.0 - 0.94 * fixture_loss(vec3(point.x, height, point.y));
	return energy * (1.0 - smoothstep(11.0, 22.0, reach));
}

vec2 classroom_axes(vec3 p) {
	return vec2(p.x + p.z, p.z - p.x) * 0.70710678;
}

bool inside_classroom_305(vec3 p, vec2 uv) {
	float edge = uv.x < 52.26 ? 3.115 : (uv.x > 58.06 ? 3.475 : 3.86);
	return p.y >= 7.64 && p.y <= 10.995 && uv.x >= 51.34 &&
		uv.x <= 58.50 && uv.y >= -3.35 && uv.y <= edge;
}

vec2 classroom_panel_offset(vec2 uv) {
	vec2 spacing = vec2(2.21, 2.308);
	vec2 grid = (uv - vec2(54.815, 0.25)) / spacing;
	return (grid - clamp(floor(grid + 0.5), vec2(-1.0), vec2(1.0))) * spacing;
}

void fragment() {
	vec3 p = rest_position;
	vec3 n = normalize(world_normal) * (FRONT_FACING ? 1.0 : -1.0);
	vec3 eye = normalize(CAMERA_POSITION_WORLD - p);
	vec3 mirror_ray = reflect(-eye, n);
	vec3 base = texture(paint, UV).rgb;
	// Compatibility returns gamma-coded color textures; the fields are data.
	if (OUTPUT_IS_SRGB) { base *= base * (0.68 + 0.32 * base) + (1.0 - base) * 0.012; }
	base *= COLOR.rgb * COLOR.rgb;
	float role = floor(finish.a * 255.0 + 0.5);
	bool flooring = role >= 208.0;
	float up = max(n.y, 0.0);
	float down = max(-n.y, 0.0);
	if (role == 80.0 || role == 125.0) {
		vec2 grid = p.xz / 0.60;
		if (role == 125.0) { grid = vec2(grid.x - grid.y, grid.x + grid.y) * 0.707107; }
		vec2 grad = max(fwidth(grid), vec2(0.0001));
		vec2 edge = 0.5 - abs(fract(grid) - 0.5);
		vec2 line = 1.0 - smoothstep(vec2(0.0), grad + 0.012, edge);
		float seam = max(line.x, line.y) * (1.0 - smoothstep(0.05, 0.30, max(grad.x, grad.y)));
		base *= 1.0 - seam * 0.23;
	}

	vec4 probe = texture(energy_field, (p.xzy + n.xzy * 0.32) / vec3(140.8, 96.0, 12.0));
	vec2 strength = probe.rg * probe.rg * 1.23;
	vec2 bearing = (probe.ba * 255.0 - 128.0) / 126.0;
	vec3 toward = normalize(vec3(bearing.x, 0.68, bearing.y));
	float empty_class = p.y > 3.55 && p.y < 6.91 ? physics_classroom(p.xz) : 0.0;
	vec3 light = strength.x * vec3(0.98, 0.995, 1.0) * (1.0 - empty_class * 0.68) +
		strength.y * vec3(1.45, 0.99, 0.57);
	vec3 flux = light / (vec3(0.37) + light);

	float floor_id = p.y < 3.35 ? 0.0 : (p.y < 7.5 ? 1.0 : 2.0);
	vec2 uv = (p.xz + n.xz * 0.17 - vec2(4.0, 0.0)) / vec2(128.0, 96.0);
	vec4 baked;
	vec4 sheet;
	continuous_receivers(uv, p.xz / vec2(140.0, 98.0), p.y, floor_id, baked, sheet);
	vec3 radiance = baked.rgb * baked.rgb * bake_max;
	radiance /= 1.0 + radiance * 0.34;
	vec3 bounce = vec3(0.092, 0.098, 0.111) + 0.024 * up;
	bounce += flux * (0.27 + 0.59 * max(dot(n, toward), 0.0));
	bounce += radiance * smoothstep(0.13, 0.89, baked.a) * (flooring ? 0.29 : 0.115);

	float loss = fixture_loss(p);
	float filled_bay = sheet.r * (1.0 - sheet.b * 0.53) * (1.0 - empty_class * 0.81) * (1.0 - loss * 0.88);
	// Neutral overhead light; a little blue spill only reaches window bays.
	// Darker room recesses stay readable via the floor bounce and base fill.
	vec3 wash = mix(vec3(0.36, 0.41, 0.465), vec3(0.26, 0.325, 0.41), sheet.b);
	wash += vec3(0.90, 0.97, 1.0) * filled_bay * (0.85 + 0.14 * up - 0.10 * down);
	float sash = (p.x + p.z) * 0.707107 + p.y * 0.44;
	float stripe_width = fwidth(sash);
	float slit = 1.0 - smoothstep(0.30, 0.47, abs(fract(sash * 0.48) - 0.5));
	float bar = smoothstep(0.035, 0.090, abs(fract(sash * 0.96) - 0.5));
	float sky = sheet.g * (0.30 + 0.70 * slit * bar * (1.0 - smoothstep(0.075, 0.42, stripe_width)));
	wash += vec3(0.10, 0.22, 0.37) * sky * (0.38 + 0.62 * max(up, abs(n.z)));
	if (role == 48.0) { wash += vec3(0.06, 0.085, 0.10) * sheet.g; }
	vec2 atrium = p.xz - vec2(70.86, 44.76);
	float atrium_fill = max(0.0, 1.0 - dot(atrium, atrium) * 0.007) * (1.0 - smoothstep(7.15, 7.6, p.y));
	wash += vec3(0.97, 0.54, 0.24) * atrium_fill;
	// A modest return from the pendants up to the dark bronze canopy.
	if (role == 64.0) { wash += vec3(0.15, 0.077, 0.032) * (0.5 + atrium_fill); }
	if (p.y > 7.46 && p.x < 44.3 && p.z < 44.5) {
		float alcove = smoothstep(7.46, 7.66, p.y) * (1.0 - smoothstep(43.5, 44.3, p.x)) *
			(1.0 - smoothstep(43.7, 44.5, p.z));
		wash += vec3(0.18, 0.206, 0.24) * alcove;
	}
	if (p.z > 74.4 && p.x > 117.05 && p.y < 7.5) {
		float auditorium = smoothstep(74.4, 75.2, p.z) * smoothstep(117.05, 117.85, p.x) *
			(1.0 - smoothstep(7.1, 7.5, p.y));
		vec2 stage = (p.xz - vec2(120.7, 83.85)) * vec2(0.33, 0.187);
		wash *= mix(vec3(1.0), vec3(0.68, 0.68, 0.79), auditorium);
		wash += vec3(1.59, 1.03, 0.40) * exp2(-dot(stage, stage) * 1.55) * (0.36 + 0.64 * up) * auditorium;
	}
	// Contact is the A channel from real cover/furniture positions. Limit it to
	// upward-facing near-floor receivers: no painted vertical vignette.
	float contact = 1.0 - 0.53 * sheet.a * up * (flooring ? 1.0 : 0.23);
	wash *= contact * (1.0 - 0.42 * loss);
	float gloss = 1.0 - finish.r;
	float rim_base = 1.0 - clamp(dot(n, eye), 0.0, 1.0);
	float rim = rim_base * rim_base * rim_base;
	float sheen = pow(max(0.0, dot(mirror_ray, toward)), 7.0 + gloss * gloss * 63.0);
	vec3 spec = flux * (0.04 + finish.g * 0.28) * gloss * (0.38 + sheen);
	vec3 emitted = base * finish.b * 2.5;
	if (role == 32.0) {
		emitted *= (1.0 - empty_class * 0.91) * (1.0 - loss * 0.96);
	}
	if (role == 16.0) { emitted = room_305_power * vec3(1.38, 1.31, 1.18); }

	// Warm pools around the existing switchable 305 fittings, clipped to the
	// stepped room outline. Neither the ceiling above nor the corridor receives it.
	vec3 task_glow = vec3(0.0);
	if (room_305_power > 0.0) {
		vec2 room_uv = classroom_axes(p);
		if (inside_classroom_305(p, room_uv)) {
			vec2 d = classroom_panel_offset(room_uv);
			float near_lamp = 1.0 / (1.0 + 0.44 * dot(d, d));
			task_glow = vec3(1.0, 0.967, 0.893) * (0.17 + 0.11 * near_lamp + up * (0.16 + 0.13 * near_lamp));
		}
	}
	vec3 door_return = vec3(0.0);
	if (doorway_light.w > 0.0) {
		vec3 q = (p - doorway_light.xyz) * vec3(1.0, 1.8, 1.0);
		float beam = doorway_light.w * (1.0 - smoothstep(0.5, 4.5, dot(q, q)));
		door_return = vec3(0.17, 0.126, 0.073) * beam * (0.55 + 0.45 * up);
	}
	vec3 diffuse = base * bounce;
#ifndef PANE
	// Corridor tile: the established Three.js receiver replaces the broad
	// diffuse fill where the same baked floor has coverage. Keep specular,
	// contact, doorway light and the existing fallback at unapplied edges.
	if (role == 244.0 && up > 0.89) {
		float receiver = smoothstep(0.25, 0.88, baked.a) * smoothstep(0.89, 0.97, up);
		vec3 baked_diffuse = base * (vec3(0.036, 0.034, 0.031) + 0.133 * radiance);
		diffuse = mix(diffuse, baked_diffuse, receiver);
	}
#endif
	vec3 colour = (diffuse + spec + rim * gloss * 0.015) * wash + emitted + base * (task_glow + door_return);

	// The first-floor Oral NIS hall carries warm reflected wood and a much
	// narrower blue-green return from the lit sign. It is bounded in plan/height.
	if (p.y >= -0.03 && p.y < 3.02 && abs(p.x - 65.13) < 11.0 && abs(p.z - 25.46) < 11.0) {
		vec2 d = p.xz - vec2(65.13, 25.46);
		vec2 hall = vec2(dot(d, vec2(0.548024, -0.836463)), dot(d, vec2(-0.836463, -0.548024)));
		float hall_mask = (1.0 - smoothstep(3.8, 5.7, abs(hall.x))) * (1.0 - smoothstep(6.8, 8.4, abs(hall.y)));
		vec2 wood = (hall - vec2(3.28, -1.0)) * vec2(0.43, 0.58);
		vec2 sign = (hall - vec2(-2.30, -1.1)) * vec2(1.01, 0.51);
		vec3 return_light = vec3(0.40, 0.199, 0.081) * exp2(-dot(wood, wood)) +
			vec3(0.031, 0.24, 0.20) * exp2(-dot(sign, sign));
		colour += base * return_light * hall_mask * (0.53 + 0.47 * up) * contact;
	}

#ifdef PANE
	float transom = role == 176.0 ? transom_coverage *
		smoothstep(0.78, 0.98, 1.0 - abs(n.y)) : 0.0;
	float reflect_weight = mix(0.78, 0.43, transom);
	// Clear glazing keeps its old transmission. Transoms use the same more
	// opaque envelope at every preset, independent of reflections.
	float pane_alpha = COLOR.a + rim * (reflections ? 0.22 : 0.09);
#else
	float reflect_weight = role >= 250.0 ? 1.0 : (role >= 241.0 ? 0.88 : (role >= 230.0 ? 0.43 : (role >= 220.0 ? 0.65 : 0.0)));
	reflect_weight *= smoothstep(0.89, 0.97, up);
#endif
	if (reflections && reflect_weight > 0.01) {
		float energy = 0.0;
		if (p.y < 2.95) {
			energy = panel_energy(p, mirror_ray, 3.0, vec2(0.0, 0.0), finish.r);
		} else if (p.y < 7.25) {
			energy = max(panel_energy(p, mirror_ray, 6.6, vec2(1.0, 0.0), finish.r),
				panel_energy(p, mirror_ray, 6.8, vec2(2.0, 0.0), finish.r));
		} else {
			energy = max(panel_energy(p, mirror_ray, 9.35, vec2(1.0, 1.0), finish.r),
				panel_energy(p, mirror_ray, 11.0, vec2(2.0, 1.0), finish.r));
		}
		if (room_305_power > 0.0 && p.y >= 7.64 && p.y < 10.93 && mirror_ray.y > 0.05) {
			vec3 hit = p + mirror_ray * ((10.93 - p.y) / mirror_ray.y);
			vec2 hit_uv = classroom_axes(hit);
			if (inside_classroom_305(p, classroom_axes(p)) && inside_classroom_305(hit, hit_uv)) {
				vec2 d = abs(classroom_panel_offset(hit_uv));
				energy = max(energy, (1.0 - smoothstep(0.22, 0.38, max(d.x, d.y))) * 0.69);
			}
		}
		float reflected = min(0.18, reflect_weight * energy * (0.15 + 1.10 * rim) * (0.60 + 0.54 * gloss));
		colour += vec3(1.0, 0.986, 0.957) * reflected;
#ifdef PANE
		colour += vec3(0.046, 0.079, 0.101) * (0.48 + rim + sky) * (1.0 - transom);
		pane_alpha += reflected * 0.20;
#else
		colour += vec3(0.012, 0.015, 0.015) * reflect_weight * rim * sky;
#endif
	}
#ifdef PANE
	vec3 room_return = vec3(0.0078, 0.0076, 0.0073) * (1.0 + 0.24 * rim);
	colour = mix(colour, colour * 0.77 + room_return, transom);
	ALPHA = mix(clamp(pane_alpha, 0.034, reflections ? 0.76 : 0.8), 0.923 + 0.045 * rim, transom);
#endif
	// Only compress lamp cores, while profiles retain the same exposure and contrast.
	colour /= 1.0 + colour * 0.28;
	ALBEDO = OUTPUT_IS_SRGB ? pow(max(colour, vec3(0.0)), vec3(0.454545)) : colour;
}
