// AgX in the same primaries and exposure as Three r171, direct Medium output.
// The polynomial and combined matrices are from three.js (MIT, see THREE-LICENSE.txt).
uniform float exposure = 1.14;
vec3 linear_sample(vec3 c) {
	return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}

vec3 display_color(vec3 light) {
	const mat3 into_wide = mat3(vec3(0.6274,0.0691,0.0164),vec3(0.3293,0.9195,0.0880),vec3(0.0433,0.0113,0.8956));
	const mat3 inset = mat3(vec3(0.856627,0.137319,0.111898),vec3(0.095121,0.761242,0.076799),vec3(0.048252,0.101439,0.811302));
	const mat3 outset = mat3(vec3(1.127101,-0.141330,-0.141330),vec3(-0.110607,1.157824,-0.110607),vec3(-0.016494,-0.016494,1.251936));
	const mat3 from_wide = mat3(vec3(1.6605,-0.1246,-0.0182),vec3(-0.5876,1.1329,-0.1006),vec3(-0.0728,-0.0083,1.1187));
	vec3 x = inset * (into_wide * (exposure * light));
	x = clamp((log2(max(x,vec3(1e-10)))+12.47393)/16.5,0.0,1.0);
	vec3 x2 = x*x;
	vec3 x4 = x2*x2;
	vec3 curve = x4*(15.5*x2 - 40.14*x + 31.96) - 6.868*x2*x + 0.4298*x2 + 0.1191*x - 0.00232;
	vec3 c = clamp(from_wide * pow(max(outset * curve,vec3(0.0)),vec3(2.2)),0.0,1.0);
	if (!OUTPUT_IS_SRGB) { return c; }
	return mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-0.055,step(vec3(0.0031308),c));
}
