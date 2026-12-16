shader_type canvas_item;
uniform bool vented = true;
uniform bool fallback = false;
uniform float transition_alpha : hint_range(0.0,1.0) = 0.0;
void fragment() {
	vec2 q = (UV - vec2(.5,.5))*vec2(1.0,.62);
	float open;
	if (vented) {
		vec2 cell = fract(q*vec2(15.,23.)+vec2(.5))-.5;
		float opening = length(cell);
		open = (1.-smoothstep(.25,.34,opening)) *
			(1.-smoothstep(.18,.23,abs(q.x)))*(1.-smoothstep(.08,.103,abs(q.y)));
	} else {
		open = (1.-smoothstep(.23,.34,abs(q.x)))*(1.-smoothstep(.080,.123,abs(q.y)));
	}
	float blocked = fallback ? 1.-open*.97 : 0.0;
	COLOR = vec4(.025,.029,.032,max(blocked,transition_alpha));
}
