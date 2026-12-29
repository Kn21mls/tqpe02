shader_type spatial;
render_mode unshaded, cull_disabled;
uniform vec3 lamps[6];
uniform vec3 tint[6];
uniform float mode;
varying vec3 point;
varying vec4 ink;
void vertex() {
	point = VERTEX;
	ink = CUSTOM0;
}
void fragment() {
	vec3 n = normalize(cross(dFdx(point),dFdy(point)));
	vec3 eye = CAMERA_POSITION_WORLD - point;
	vec3 v = normalize(eye);
	if (dot(v,n)<0.0) n = -n;
	float kind = floor(ink.a*255.0+0.5);
	float d = length(eye);
	vec3 col = ink.rgb;
	float floor_mask = step(0.92,n.y)*step(point.y,-0.33);
	float grazing = pow(1.0-clamp(abs(dot(v,n)),0.0,1.0),4.0);
	if(kind < 6.5) {
		float polish = max(floor_mask*0.53,kind==1.0?0.82:(kind==4.0?0.46:0.12));
		if (floor_mask>0.5 && mode!=2.0 && mode!=4.0){
			vec2 tile = abs(fract((point.xz+0.12)/0.6)-0.5);
			vec2 aa = clamp(fwidth(point.xz/0.6),vec2(0.002),vec2(0.2));
			vec2 edge = smoothstep(vec2(0.495)-aa,vec2(0.5)+aa,tile);
			col *= 1.0-max(edge.x,edge.y)*0.15*(1.0-smoothstep(6.0,20.0,d));
		}
		vec3 ref = reflect(-v,n);
		vec3 spec = vec3(0.0);
		for(int j=0;j<6;j++){
			vec3 r = lamps[j]-point;
			vec3 l = normalize(r);
			float g = max(0.0,dot(ref,l));
			spec += tint[j]/(10.0+dot(r,r))*sqrt(max(0.0,dot(n,l)))*(0.39*pow(g,20.0)+0.75*pow(g,mix(34.0,186.0,polish)));
		}
		col += spec*(polish*(0.48+0.4*grazing)/(1.0+0.72*max(spec.r,max(spec.g,spec.b))));
	}
#ifdef GLASS
	ALPHA = 0.12+0.32*grazing;
	col = mix(col,vec3(0.225,0.25,0.26),0.53);
#endif
	ALBEDO = col;
}
